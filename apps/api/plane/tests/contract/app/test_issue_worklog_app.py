# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Contract tests for issue worklogs (time tracking).

Covered rules:
- worklogs are scoped to the issue named in the URL;
- logging time requires the project to have ``is_time_tracking_enabled``;
- any active project member can read the worklogs of an issue;
- entries can be edited or deleted by their author or a project admin only.
"""

from uuid import uuid4

import pytest
from rest_framework import status
from rest_framework.test import APIClient

from plane.db.models import Issue, IssueWorkLog, Project, ProjectMember, User, WorkspaceMember

LIST_URL = "/api/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/worklogs/"
DETAIL_URL = LIST_URL + "{pk}/"


def _url(tpl, workspace, project, issue, **kwargs):
    return tpl.format(slug=workspace.slug, project_id=project.id, issue_id=issue.id, **kwargs)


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
        duration=90,
        description="Pairing session",
    )


@pytest.mark.contract
@pytest.mark.django_db
class TestIssueWorkLog:
    def test_member_logs_time(self, session_client, workspace, project, issue, create_user):
        response = session_client.post(
            _url(LIST_URL, workspace, project, issue),
            {"duration": 120, "description": "Implementation"},
            format="json",
        )
        assert response.status_code == status.HTTP_201_CREATED, getattr(response, "data", None)
        assert response.data["duration"] == 120
        assert response.data["description"] == "Implementation"

        worklog = IssueWorkLog.objects.get(pk=response.data["id"])
        assert worklog.logged_by_id == create_user.id
        assert worklog.issue_id == issue.id
        assert worklog.project_id == project.id

    def test_member_lists_issue_worklogs(self, session_client, workspace, project, issue, worklog):
        response = session_client.get(_url(LIST_URL, workspace, project, issue))

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        results = response.data["results"] if isinstance(response.data, dict) else response.data
        assert [str(entry["id"]) for entry in results] == [str(worklog.id)]
        assert results[0]["logged_by_detail"]["display_name"]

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
            duration=15,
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

        response = session_client.post(
            _url(LIST_URL, workspace, foreign_project, issue),
            {"duration": 30},
            format="json",
        )

        assert response.status_code == status.HTTP_404_NOT_FOUND
        assert not IssueWorkLog.objects.filter(issue=issue).exists()

    def test_project_without_time_tracking_rejects_new_entries(self, session_client, workspace, project, issue):
        project.is_time_tracking_enabled = False
        project.save(update_fields=["is_time_tracking_enabled"])

        response = session_client.post(
            _url(LIST_URL, workspace, project, issue),
            {"duration": 45},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert not IssueWorkLog.objects.filter(issue=issue).exists()

    @pytest.mark.parametrize("duration", [0, -5, 1441])
    def test_duration_must_be_between_one_and_1440_minutes(self, session_client, workspace, project, issue, duration):
        response = session_client.post(
            _url(LIST_URL, workspace, project, issue),
            {"duration": duration},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert not IssueWorkLog.objects.filter(issue=issue).exists()

    def test_author_edits_own_entry(self, session_client, workspace, project, issue, worklog):
        response = session_client.patch(
            _url(DETAIL_URL, workspace, project, issue, pk=worklog.id),
            {"duration": 60, "description": "Revised"},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        worklog.refresh_from_db()
        assert worklog.duration == 60
        assert worklog.description == "Revised"

    def test_other_member_cannot_edit_entry(self, member_client, workspace, project, issue, worklog):
        response = member_client.patch(
            _url(DETAIL_URL, workspace, project, issue, pk=worklog.id),
            {"duration": 5},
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
            duration=30,
        )

        response = session_client.patch(
            _url(DETAIL_URL, workspace, project, issue, pk=entry.id),
            {"duration": 35},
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
            duration=10,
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
