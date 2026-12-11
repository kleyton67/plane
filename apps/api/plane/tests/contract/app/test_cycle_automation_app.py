# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Contract tests for recurring cycle creation.

``/cycle-automation/`` stores one schedule per project (admin only) and the
``create_scheduled_cycles`` task turns a due schedule into a cycle whose name
carries its sequence id (``<name> - <sequence>``).
"""

from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from plane.bgtasks.cycle_automation_task import create_scheduled_cycles
from plane.db.models import Cycle, CycleAutomation, Project, ProjectMember, User, WorkspaceMember

URL = "/api/workspaces/{slug}/projects/{project_id}/cycle-automation/"
DETAIL_URL = URL + "{pk}/"


def _url(workspace, project, **kwargs):
    return URL.format(slug=workspace.slug, project_id=project.id, **kwargs)


@pytest.fixture(autouse=True)
def _no_background_tasks(mock_celery):
    """No activity/webhook tasks while these tests run."""


@pytest.fixture
def project(db, workspace, create_user):
    project = Project.objects.create(
        name="Automated Cycles",
        identifier="AUT",
        workspace=workspace,
        created_by=create_user,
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


def _make_automation(project, **kwargs):
    defaults = {
        "name": "Sprint",
        "interval_days": 7,
        "next_run_at": timezone.now() - timedelta(days=1),
    }
    defaults.update(kwargs)
    return CycleAutomation.objects.create(
        project=project,
        workspace=project.workspace,
        **defaults,
    )


@pytest.mark.contract
@pytest.mark.django_db
class TestCycleAutomationApi:
    def test_admin_creates_schedule(self, session_client, workspace, project):
        response = session_client.post(
            _url(workspace, project),
            {"name": "Sprint", "interval_days": 14},
            format="json",
        )

        assert response.status_code == status.HTTP_201_CREATED, getattr(response, "data", None)
        assert response.data["name"] == "Sprint"
        assert response.data["interval_days"] == 14
        assert response.data["sequence"] == 0
        assert response.data["next_run_at"] is not None

        automation = CycleAutomation.objects.get(project=project)
        assert automation.interval_days == 14
        assert automation.next_run_at > timezone.now()
        assert automation.next_run_at <= timezone.now() + timedelta(days=15)

    def test_second_save_updates_instead_of_duplicating(self, session_client, workspace, project):
        first = session_client.post(_url(workspace, project), {"name": "Sprint", "interval_days": 7}, format="json")
        second = session_client.post(_url(workspace, project), {"name": "Iteration", "interval_days": 3}, format="json")

        assert first.status_code == status.HTTP_201_CREATED
        assert second.status_code == status.HTTP_200_OK, getattr(second, "data", None)
        assert CycleAutomation.objects.filter(project=project).count() == 1
        automation = CycleAutomation.objects.get(project=project)
        assert automation.name == "Iteration"
        assert automation.interval_days == 3

    @pytest.mark.parametrize("interval_days", [0, 366])
    def test_interval_is_validated(self, session_client, workspace, project, interval_days):
        response = session_client.post(
            _url(workspace, project),
            {"name": "Sprint", "interval_days": interval_days},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert not CycleAutomation.objects.filter(project=project).exists()

    def test_blank_name_is_rejected(self, session_client, workspace, project):
        response = session_client.post(
            _url(workspace, project),
            {"name": "   ", "interval_days": 7},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert not CycleAutomation.objects.filter(project=project).exists()

    def test_member_cannot_configure_schedule(self, member_client, workspace, project):
        response = member_client.post(
            _url(workspace, project),
            {"name": "Sprint", "interval_days": 7},
            format="json",
        )

        assert response.status_code == status.HTTP_403_FORBIDDEN
        assert not CycleAutomation.objects.filter(project=project).exists()

    def test_guests_cannot_configure_schedule(self, workspace, project):
        guest = User.objects.create(
            email=f"guest-{uuid4().hex[:8]}@plane.so",
            username=f"guest_{uuid4().hex[:8]}",
            first_name="Guest",
        )
        WorkspaceMember.objects.create(workspace=workspace, member=guest, role=5)
        ProjectMember.objects.create(project=project, member=guest, workspace=workspace, role=5)
        client = APIClient()
        client.force_authenticate(user=guest)

        response = client.post(_url(workspace, project), {"name": "Sprint", "interval_days": 7}, format="json")

        assert response.status_code == status.HTTP_403_FORBIDDEN

    def test_patch_rearms_the_schedule(self, session_client, workspace, project):
        automation = _make_automation(project, next_run_at=timezone.now() + timedelta(days=30))

        response = session_client.patch(
            DETAIL_URL.format(slug=workspace.slug, project_id=project.id, pk=automation.id),
            {"interval_days": 10},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        automation.refresh_from_db()
        assert automation.interval_days == 10
        assert automation.next_run_at <= timezone.now() + timedelta(days=11)


@pytest.mark.contract
@pytest.mark.django_db
class TestScheduledCycleCreation:
    def test_due_schedule_creates_a_named_cycle(self, db, workspace, project):
        automation = _make_automation(project, name="Sprint", interval_days=7)

        create_scheduled_cycles()

        cycle = Cycle.objects.get(project=project)
        assert cycle.name == "Sprint - 1"
        assert cycle.start_date == automation.next_run_at
        assert cycle.end_date == automation.next_run_at + timedelta(days=7)
        assert cycle.owned_by_id is not None

        automation.refresh_from_db()
        assert automation.sequence == 1
        assert automation.last_run_at is not None
        assert automation.next_run_at > timezone.now()

    def test_each_run_uses_the_next_id(self, db, workspace, project):
        automation = _make_automation(project, name="Sprint")
        create_scheduled_cycles()

        # Make the schedule due again to simulate the next window.
        CycleAutomation.objects.filter(pk=automation.pk).update(next_run_at=timezone.now() - timedelta(minutes=1))
        create_scheduled_cycles()

        names = list(Cycle.objects.filter(project=project).order_by("created_at").values_list("name", flat=True))
        assert names == ["Sprint - 1", "Sprint - 2"]

    def test_future_schedule_does_not_create_a_cycle(self, db, workspace, project):
        _make_automation(project, next_run_at=timezone.now() + timedelta(days=2))

        create_scheduled_cycles()

        assert not Cycle.objects.filter(project=project).exists()

    def test_disabled_schedule_does_not_create_a_cycle(self, db, workspace, project):
        _make_automation(project, is_enabled=False)

        create_scheduled_cycles()

        assert not Cycle.objects.filter(project=project).exists()

    def test_archived_project_is_skipped(self, db, workspace, project):
        _make_automation(project)
        project.archived_at = timezone.now()
        project.save(update_fields=["archived_at"])

        create_scheduled_cycles()

        assert not Cycle.objects.filter(project=project).exists()

    def test_late_run_moves_next_run_into_the_future(self, db, workspace, project):
        automation = _make_automation(project, interval_days=7, next_run_at=timezone.now() - timedelta(days=40))

        create_scheduled_cycles()

        automation.refresh_from_db()
        assert automation.next_run_at > timezone.now()
        assert automation.next_run_at <= timezone.now() + timedelta(days=7)
        # A missed batch creates one cycle and skips the missed windows.
        assert Cycle.objects.filter(project=project).count() == 1
