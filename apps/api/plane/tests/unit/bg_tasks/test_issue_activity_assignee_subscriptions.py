# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Assignees are auto-subscribed to work items they are assigned to."""

import json
from unittest.mock import patch
from uuid import uuid4

import pytest

from plane.bgtasks.issue_activities_task import issue_activity
from plane.db.models import (
    Issue,
    IssueAssignee,
    IssueSubscriber,
    Project,
    ProjectMember,
    User,
    WorkspaceMember,
)


def _project(workspace, create_user):
    project = Project.objects.create(
        name="Notify Project", identifier="NTF", workspace=workspace, created_by=create_user
    )
    ProjectMember.objects.create(project=project, member=create_user, workspace=workspace, role=20)
    return project


def _issue(project, create_user):
    issue = Issue(name="Notify task", project=project, workspace=project.workspace)
    issue.save(created_by_id=create_user.id)
    return issue


def _assignee(workspace, project):
    user = User.objects.create(
        email=f"assignee-{uuid4().hex[:8]}@plane.so",
        username=f"assignee_{uuid4().hex[:8]}",
        first_name="Assignee",
    )
    WorkspaceMember.objects.create(workspace=workspace, member=user, role=15)
    ProjectMember.objects.create(project=project, member=user, workspace=workspace, role=15)
    return user


@pytest.mark.unit
@pytest.mark.django_db
def test_issue_creation_subscribes_default_assignee(workspace, create_user):
    project = _project(workspace, create_user)
    issue = _issue(project, create_user)
    assignee = _assignee(workspace, project)
    # Simulates the project default assignee, which is not in `requested_data`.
    IssueAssignee.objects.create(issue=issue, assignee=assignee, project=project, workspace=workspace)

    with patch("plane.bgtasks.issue_activities_task.notifications.delay"):
        issue_activity(
            type="issue.activity.created",
            requested_data=json.dumps({"name": issue.name}),
            current_instance=None,
            issue_id=str(issue.id),
            actor_id=str(create_user.id),
            project_id=str(project.id),
            epoch=1,
            origin=None,
        )

    assert IssueSubscriber.objects.filter(issue=issue, subscriber=assignee).exists()


@pytest.mark.unit
@pytest.mark.django_db
def test_assigning_issue_subscribes_new_assignee(workspace, create_user):
    project = _project(workspace, create_user)
    issue = _issue(project, create_user)
    assignee = _assignee(workspace, project)

    with patch("plane.bgtasks.issue_activities_task.notifications.delay"):
        issue_activity(
            type="issue.activity.updated",
            requested_data=json.dumps({"assignee_ids": [str(assignee.id)]}),
            current_instance=json.dumps({"assignee_ids": []}),
            issue_id=str(issue.id),
            actor_id=str(create_user.id),
            project_id=str(project.id),
            epoch=1,
            origin=None,
        )

    assert IssueSubscriber.objects.filter(issue=issue, subscriber=assignee).exists()
