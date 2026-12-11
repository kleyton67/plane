# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Contract tests for the workspace timesheet endpoints.

``/worklogs/`` lists the worklogs of every project the caller belongs to and
accepts ``logged_by``, ``project`` and ``created_at`` filters.
``/worklogs/summary/`` aggregates the same, filtered dataset by member,
project and day. Workspace guests are refused.
"""

from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from plane.db.models import Issue, IssueWorkLog, Project, ProjectMember, User, WorkspaceMember

LIST_URL = "/api/workspaces/{slug}/worklogs/"
SUMMARY_URL = "/api/workspaces/{slug}/worklogs/summary/"


@pytest.fixture(autouse=True)
def _no_background_tasks(mock_celery):
    """Deletes schedule cleanup tasks; keep them out of the broker."""


def _make_issue(name, project, workspace, author):
    issue = Issue(name=name, project=project, workspace=workspace)
    issue.save(created_by_id=author.id)
    return issue


def _make_worklog(issue, project, user, duration, days_ago=0):
    worklog = IssueWorkLog.objects.create(
        issue=issue,
        project=project,
        workspace=project.workspace,
        logged_by=user,
        duration=duration,
        description=f"{user.first_name} {duration}m",
    )
    if days_ago:
        # `created_at` is auto_now_add, so it is set straight through the queryset.
        IssueWorkLog.objects.filter(pk=worklog.pk).update(created_at=timezone.now() - timedelta(days=days_ago))
        worklog.refresh_from_db()
    return worklog


@pytest.fixture
def project(db, workspace, create_user):
    project = Project.objects.create(
        name="Timesheet Project",
        identifier="TSP",
        workspace=workspace,
        created_by=create_user,
        is_time_tracking_enabled=True,
    )
    ProjectMember.objects.create(project=project, member=create_user, workspace=workspace, role=20)
    return project


@pytest.fixture
def member(db, workspace, project):
    user = User.objects.create(
        email=f"member-{uuid4().hex[:8]}@plane.so",
        username=f"member_{uuid4().hex[:8]}",
        first_name="Member",
    )
    WorkspaceMember.objects.create(workspace=workspace, member=user, role=15)
    ProjectMember.objects.create(project=project, member=user, workspace=workspace, role=15)
    return user


@pytest.fixture
def member_client(member):
    """Session client for a workspace MEMBER (role 15)."""
    client = APIClient()
    client.force_authenticate(user=member)
    return client


@pytest.fixture
def issue(db, workspace, project, create_user):
    return _make_issue("Timesheet item", project, workspace, create_user)


@pytest.fixture
def foreign_project(db, workspace, create_user):
    """A project in the workspace the caller below is *not* a member of."""
    owner = User.objects.create(
        email=f"owner-{uuid4().hex[:8]}@plane.so",
        username=f"owner_{uuid4().hex[:8]}",
        first_name="Owner",
    )
    WorkspaceMember.objects.create(workspace=workspace, member=owner, role=20)
    project = Project.objects.create(
        name="Foreign Project",
        identifier="FRG",
        workspace=workspace,
        created_by=owner,
        is_time_tracking_enabled=True,
    )
    ProjectMember.objects.create(project=project, member=owner, workspace=workspace, role=20)
    # `BaseModel.save()` clears `created_by` unless it is handed in explicitly.
    return {"project": project, "owner": owner}


@pytest.mark.contract
@pytest.mark.django_db
class TestWorkspaceTimesheet:
    def test_member_only_sees_projects_they_belong_to(
        self, member_client, workspace, project, issue, member, foreign_project
    ):
        own = _make_worklog(issue, project, member, 60)
        foreign_issue = _make_issue("Foreign item", foreign_project["project"], workspace, foreign_project["owner"])
        foreign = _make_worklog(foreign_issue, foreign_project["project"], foreign_project["owner"], 30)

        response = member_client.get(LIST_URL.format(slug=workspace.slug))

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        ids = [str(entry["id"]) for entry in response.data["results"]]
        assert str(own.id) in ids
        assert str(foreign.id) not in ids

    def test_workspace_admin_sees_projects_they_do_not_belong_to(
        self, session_client, workspace, project, issue, create_user, foreign_project
    ):
        in_project = _make_worklog(issue, project, create_user, 60)
        foreign_issue = _make_issue("Foreign item", foreign_project["project"], workspace, foreign_project["owner"])
        in_foreign = _make_worklog(foreign_issue, foreign_project["project"], foreign_project["owner"], 30)

        response = session_client.get(LIST_URL.format(slug=workspace.slug))

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        ids = [str(entry["id"]) for entry in response.data["results"]]
        assert str(in_project.id) in ids
        assert str(in_foreign.id) in ids

    def test_rows_carry_member_project_and_work_item_details(
        self, session_client, workspace, project, issue, create_user
    ):
        _make_worklog(issue, project, create_user, 45)

        response = session_client.get(LIST_URL.format(slug=workspace.slug))

        row = response.data["results"][0]
        assert row["duration"] == 45
        assert str(row["logged_by_detail"]["id"]) == str(create_user.id)
        assert row["project_detail"]["identifier"] == "TSP"
        assert row["issue_detail"]["sequence_id"] == issue.sequence_id

    def test_filter_by_member(self, session_client, workspace, project, issue, create_user, member):
        own = _make_worklog(issue, project, create_user, 60)
        other = _make_worklog(issue, project, member, 30)

        response = session_client.get(LIST_URL.format(slug=workspace.slug), {"logged_by": str(member.id)})

        ids = [str(entry["id"]) for entry in response.data["results"]]
        assert ids == [str(other.id)]
        assert str(own.id) not in ids

    def test_filter_by_project(self, session_client, workspace, project, issue, create_user, foreign_project):
        # An admin sees both projects, so only the filter narrows the list.
        in_project = _make_worklog(issue, project, create_user, 60)
        foreign_issue = _make_issue("Foreign item", foreign_project["project"], workspace, create_user)
        in_foreign = _make_worklog(foreign_issue, foreign_project["project"], create_user, 30)

        response = session_client.get(LIST_URL.format(slug=workspace.slug), {"project": str(project.id)})

        ids = [str(entry["id"]) for entry in response.data["results"]]
        assert ids == [str(in_project.id)]
        assert str(in_foreign.id) not in ids

    def test_filter_by_period(self, session_client, workspace, project, issue, create_user):
        old = _make_worklog(issue, project, create_user, 60, days_ago=40)
        recent = _make_worklog(issue, project, create_user, 30, days_ago=1)

        today = timezone.now().date()
        response = session_client.get(
            LIST_URL.format(slug=workspace.slug),
            {"created_at": f"{(today - timedelta(days=7)).isoformat()};after"},
        )

        ids = [str(entry["id"]) for entry in response.data["results"]]
        assert ids == [str(recent.id)]
        assert str(old.id) not in ids

    def test_unknown_filters_are_ignored(self, session_client, workspace, project, issue, create_user):
        entry = _make_worklog(issue, project, create_user, 60)

        response = session_client.get(LIST_URL.format(slug=workspace.slug), {"state": str(uuid4())})

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        assert [str(row["id"]) for row in response.data["results"]] == [str(entry.id)]

    def test_summary_groups_by_member_project_and_day(
        self, session_client, workspace, project, issue, create_user, member
    ):
        _make_worklog(issue, project, create_user, 60)
        _make_worklog(issue, project, create_user, 30, days_ago=1)
        _make_worklog(issue, project, member, 45)

        response = session_client.get(SUMMARY_URL.format(slug=workspace.slug))

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        data = response.data
        assert data["total_minutes"] == 135
        assert data["total_worklogs"] == 3

        by_user = {row["logged_by"]: row for row in data["by_user"]}
        assert by_user[str(create_user.id)]["total_minutes"] == 90
        assert by_user[str(create_user.id)]["worklog_count"] == 2
        assert str(by_user[str(create_user.id)]["logged_by_detail"]["id"]) == str(create_user.id)
        assert by_user[str(member.id)]["total_minutes"] == 45

        assert data["by_project"][0]["project"] == str(project.id)
        assert data["by_project"][0]["project_detail"]["identifier"] == "TSP"
        assert data["by_project"][0]["total_minutes"] == 135

        assert sum(row["total_minutes"] for row in data["by_date"]) == 135

    def test_summary_respects_the_same_filters(self, session_client, workspace, project, issue, create_user, member):
        _make_worklog(issue, project, create_user, 60)
        _make_worklog(issue, project, member, 45)

        response = session_client.get(SUMMARY_URL.format(slug=workspace.slug), {"logged_by": str(member.id)})

        assert response.data["total_minutes"] == 45
        assert [row["logged_by"] for row in response.data["by_user"]] == [str(member.id)]

    def test_workspace_guest_is_refused(self, workspace, project, issue, create_user):
        guest = User.objects.create(
            email=f"guest-{uuid4().hex[:8]}@plane.so",
            username=f"guest_{uuid4().hex[:8]}",
            first_name="Guest",
        )
        WorkspaceMember.objects.create(workspace=workspace, member=guest, role=5)
        client = APIClient()
        client.force_authenticate(user=guest)

        list_response = client.get(LIST_URL.format(slug=workspace.slug))
        summary_response = client.get(SUMMARY_URL.format(slug=workspace.slug))

        assert list_response.status_code == status.HTTP_403_FORBIDDEN
        assert summary_response.status_code == status.HTTP_403_FORBIDDEN
