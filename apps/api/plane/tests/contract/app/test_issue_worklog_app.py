# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Contract tests for issue worklogs (time tracking).

Covered rules:
- worklogs are scoped to the issue named in the URL;
- a worklog is always stored as a start/end interval, with duration derived from it;
- logging time requires the project to have ``is_time_tracking_enabled``;
- any active project member can read the worklogs of an issue;
- entries can be edited or deleted by their author or a project admin only.
"""

from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from plane.db.models import Issue, IssueWorkLog, Project, ProjectMember, User, WorkspaceMember

LIST_URL = "/api/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/worklogs/"
DETAIL_URL = LIST_URL + "{pk}/"


def _url(tpl, workspace, project, issue, **kwargs):
    return tpl.format(slug=workspace.slug, project_id=project.id, issue_id=issue.id, **kwargs)


def _time_range(minutes, ended_at=None):
    ended_at = ended_at or timezone.now()
    return {"started_at": ended_at - timedelta(minutes=minutes), "ended_at": ended_at}


@pytest.fixture(autouse=True)
def _no_background_tasks(mock_celery):
    """Worklog deletes schedule cleanup tasks; keep them out of the broker."""


@pytest.fixture
def project(db, workspace, create_user):
    """A project with time tracking enabled; ``create_user`` is its ADMIN."""
    project = Project.objects.create(
        name="Tracked Project",
        identifier="TRK",
        workspace=workspace,
        created_by=create_user,
        is_time_tracking_enabled=True,
    )
    ProjectMember.objects.create(project=project, member=create_user, workspace=workspace, role=20)
    return project


@pytest.fixture
def issue(db, workspace, project, create_user):
    issue = Issue(name="Log time here", project=project, workspace=workspace)
    issue.save(created_by_id=create_user.id)
    return issue


@pytest.fixture
def member(db, workspace, project):
    """An active project MEMBER (role 15)."""
    user = User.objects.create(
        email=f"member-{uuid4().hex[:8]}@plane.so",
        username=f"member_{uuid4().hex[:8]}",
        first_name="Member",
    )
    user.set_password("test-password")
    user.save()
    WorkspaceMember.objects.create(workspace=workspace, member=user, role=15)
    ProjectMember.objects.create(project=project, member=user, workspace=workspace, role=15)
    return user


@pytest.fixture
def member_client(member):
    client = APIClient()
    client.force_authenticate(user=member)
    return client


@pytest.fixture
def worklog(db, project, issue, create_user):
    return IssueWorkLog.objects.create(
        issue=issue,
        project=project,
        workspace=project.workspace,
        logged_by=create_user,
        description="Pairing session",
        **_time_range(90),
    )


@pytest.mark.contract
@pytest.mark.django_db
class TestIssueWorkLog:
    def test_member_logs_time_as_start_and_end(self, session_client, workspace, project, issue, create_user):
        ended_at = timezone.now().replace(microsecond=0)
        started_at = ended_at - timedelta(minutes=120)
        response = session_client.post(
            _url(LIST_URL, workspace, project, issue),
            {
                "started_at": started_at.isoformat(),
                "ended_at": ended_at.isoformat(),
                "description": "Implementation",
            },
            format="json",
        )
        assert response.status_code == status.HTTP_201_CREATED, getattr(response, "data", None)
        assert response.data["duration"] == 120
        assert response.data["description"] == "Implementation"
        assert response.data["started_at"]
        assert response.data["ended_at"]

        worklog = IssueWorkLog.objects.get(pk=response.data["id"])
        assert worklog.logged_by_id == create_user.id
        assert worklog.issue_id == issue.id
        assert worklog.project_id == project.id
        assert worklog.started_at == started_at
        assert worklog.ended_at == ended_at

    def test_short_interval_rounds_up_to_one_minute(self, session_client, workspace, project, issue):
        ended_at = timezone.now().replace(microsecond=0)
        started_at = ended_at - timedelta(seconds=20)
        response = session_client.post(
            _url(LIST_URL, workspace, project, issue),
            {"started_at": started_at.isoformat(), "ended_at": ended_at.isoformat()},
            format="json",
        )

        assert response.status_code == status.HTTP_201_CREATED, getattr(response, "data", None)
        assert response.data["duration"] == 1

    @pytest.mark.parametrize("missing_field", ["started_at", "ended_at"])
    def test_start_and_end_are_required(self, session_client, workspace, project, issue, missing_field):
        payload = {key: value.isoformat() for key, value in _time_range(30).items()}
        payload.pop(missing_field)

        response = session_client.post(_url(LIST_URL, workspace, project, issue), payload, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert not IssueWorkLog.objects.filter(issue=issue).exists()

    def test_end_must_be_after_start(self, session_client, workspace, project, issue):
        now = timezone.now().replace(microsecond=0)
        response = session_client.post(
            _url(LIST_URL, workspace, project, issue),
            {"started_at": now.isoformat(), "ended_at": now.isoformat()},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert not IssueWorkLog.objects.filter(issue=issue).exists()

    def test_range_cannot_exceed_24_hours(self, session_client, workspace, project, issue):
        ended_at = timezone.now().replace(microsecond=0)
        started_at = ended_at - timedelta(hours=24, minutes=1)
        response = session_client.post(
            _url(LIST_URL, workspace, project, issue),
            {"started_at": started_at.isoformat(), "ended_at": ended_at.isoformat()},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert not IssueWorkLog.objects.filter(issue=issue).exists()

    def test_member_lists_issue_worklogs(self, session_client, workspace, project, issue, worklog):
        response = session_client.get(_url(LIST_URL, workspace, project, issue))

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        results = response.data["results"] if isinstance(response.data, dict) else response.data
        assert [str(entry["id"]) for entry in results] == [str(worklog.id)]
        assert results[0]["logged_by_detail"]["display_name"]
        assert results[0]["started_at"]
        assert results[0]["ended_at"]

    def test_worklogs_are_scoped_to_the_url_issue(
        self, session_client, workspace, project, issue, create_user, worklog
    ):
        other_issue = Issue(name="Unrelated", project=project, workspace=workspace)
        other_issue.save(created_by_id=create_user.id)
        other_worklog = IssueWorkLog.objects.create(
            issue=other_issue,
            project=project,
            workspace=project.workspace,
            logged_by=create_user,
            **_time_range(15),
        )

        response = session_client.get(_url(LIST_URL, workspace, project, issue))

        assert response.status_code == status.HTTP_200_OK
        results = response.data["results"] if isinstance(response.data, dict) else response.data
        ids = [str(entry["id"]) for entry in results]
        assert str(worklog.id) in ids
        assert str(other_worklog.id) not in ids

    def test_cannot_log_time_for_another_project_issue(self, session_client, workspace, project, issue, create_user):
        foreign_project = Project.objects.create(
            name="Foreign Project",
            identifier="FRN",
            workspace=workspace,
            created_by=create_user,
            is_time_tracking_enabled=True,
        )
        ProjectMember.objects.create(project=foreign_project, member=create_user, workspace=workspace, role=20)

        payload = {key: value.isoformat() for key, value in _time_range(30).items()}
        response = session_client.post(
            _url(LIST_URL, workspace, foreign_project, issue),
            payload,
            format="json",
        )

        assert response.status_code == status.HTTP_404_NOT_FOUND
        assert not IssueWorkLog.objects.filter(issue=issue).exists()

    def test_project_without_time_tracking_rejects_new_entries(self, session_client, workspace, project, issue):
        project.is_time_tracking_enabled = False
        project.save(update_fields=["is_time_tracking_enabled"])

        payload = {key: value.isoformat() for key, value in _time_range(45).items()}
        response = session_client.post(
            _url(LIST_URL, workspace, project, issue),
            payload,
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert not IssueWorkLog.objects.filter(issue=issue).exists()

    def test_author_edits_own_entry(self, session_client, workspace, project, issue, worklog):
        new_range = _time_range(60)
        response = session_client.patch(
            _url(DETAIL_URL, workspace, project, issue, pk=worklog.id),
            {
                "started_at": new_range["started_at"].isoformat(),
                "ended_at": new_range["ended_at"].isoformat(),
                "description": "Revised",
            },
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        worklog.refresh_from_db()
        assert worklog.duration == 60
        assert worklog.started_at == new_range["started_at"]
        assert worklog.ended_at == new_range["ended_at"]
        assert worklog.description == "Revised"

    def test_partial_update_rejects_end_before_existing_start(
        self, session_client, workspace, project, issue, worklog
    ):
        response = session_client.patch(
            _url(DETAIL_URL, workspace, project, issue, pk=worklog.id),
            {"ended_at": (worklog.started_at - timedelta(minutes=5)).isoformat()},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        worklog.refresh_from_db()
        assert worklog.duration == 90

    def test_other_member_cannot_edit_entry(self, member_client, workspace, project, issue, worklog):
        new_range = _time_range(5)
        response = member_client.patch(
            _url(DETAIL_URL, workspace, project, issue, pk=worklog.id),
            {
                "started_at": new_range["started_at"].isoformat(),
                "ended_at": new_range["ended_at"].isoformat(),
            },
            format="json",
        )

        assert response.status_code == status.HTTP_403_FORBIDDEN
        worklog.refresh_from_db()
        assert worklog.duration == 90

    def test_project_admin_edits_another_members_entry(self, session_client, workspace, project, issue, member):
        entry = IssueWorkLog.objects.create(
            issue=issue,
            project=project,
            workspace=project.workspace,
            logged_by=member,
            **_time_range(30),
        )

        new_range = _time_range(35)
        response = session_client.patch(
            _url(DETAIL_URL, workspace, project, issue, pk=entry.id),
            {
                "started_at": new_range["started_at"].isoformat(),
                "ended_at": new_range["ended_at"].isoformat(),
            },
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        entry.refresh_from_db()
        assert entry.duration == 35

    def test_author_deletes_own_entry(self, member_client, workspace, project, issue, member):
        entry = IssueWorkLog.objects.create(
            issue=issue,
            project=project,
            workspace=project.workspace,
            logged_by=member,
            **_time_range(10),
        )

        response = member_client.delete(_url(DETAIL_URL, workspace, project, issue, pk=entry.id))

        assert response.status_code == status.HTTP_204_NO_CONTENT
        assert not IssueWorkLog.objects.filter(pk=entry.id).exists()

    def test_other_member_cannot_delete_entry(self, member_client, workspace, project, issue, worklog):
        response = member_client.delete(_url(DETAIL_URL, workspace, project, issue, pk=worklog.id))

        assert response.status_code == status.HTTP_403_FORBIDDEN
        assert IssueWorkLog.objects.filter(pk=worklog.id).exists()

    def test_non_member_cannot_read_worklogs(self, workspace, project, issue, worklog):
        outsider = User.objects.create(
            email=f"outsider-{uuid4().hex[:8]}@plane.so",
            username=f"outsider_{uuid4().hex[:8]}",
            first_name="Outsider",
        )
        client = APIClient()
        client.force_authenticate(user=outsider)

        response = client.get(_url(LIST_URL, workspace, project, issue))

        assert response.status_code == status.HTTP_403_FORBIDDEN
