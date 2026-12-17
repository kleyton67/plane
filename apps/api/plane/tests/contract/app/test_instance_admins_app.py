# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Contract tests for managing instance admins from god mode."""

from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from plane.db.models import User
from plane.license.models import Instance, InstanceAdmin

LIST_URL = "/api/instances/admins/"
DETAIL_URL = "/api/instances/admins/{pk}/"


def _make_user(email, username, is_active=True):
    user = User.objects.create(email=email, username=username, first_name=username, is_active=is_active)
    user.set_password("Admin-pass-123!")
    user.save()
    return user


@pytest.fixture
def instance(db):
    return Instance.objects.create(
        instance_name="Test Instance",
        instance_id=str(uuid4()),
        current_version="1.0.0",
        domain="http://localhost:8000",
        last_checked_at=timezone.now(),
        is_setup_done=True,
    )


@pytest.fixture
def admin_user(db, instance):
    user = _make_user("god@plane.so", "god")
    InstanceAdmin.objects.create(instance=instance, user=user, role=20)
    return user


@pytest.fixture
def admin_client(admin_user):
    client = APIClient()
    client.force_authenticate(user=admin_user)
    return client


@pytest.mark.contract
@pytest.mark.django_db
class TestInstanceAdmins:
    def test_any_admin_can_list_admins(self, admin_client, instance, admin_user):
        response = admin_client.get(LIST_URL)

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        data = response.data["results"] if isinstance(response.data, dict) else response.data
        assert any(str(row["user"]) == str(admin_user.id) for row in data)
        assert all(row["user_detail"]["email"] for row in data)

    def test_admin_adds_an_existing_user_as_admin(self, admin_client, instance):
        target = _make_user("second@plane.so", "second")

        response = admin_client.post(LIST_URL, {"email": target.email.upper()}, format="json")

        assert response.status_code == status.HTTP_201_CREATED, getattr(response, "data", None)
        assert str(response.data["user"]) == str(target.id)
        assert response.data["role"] == 20
        assert response.data["user_detail"]["email"] == target.email
        assert InstanceAdmin.objects.filter(instance=instance, user=target, role=20).exists()

    def test_rejects_invalid_missing_and_unknown_email(self, admin_client):
        missing = admin_client.post(LIST_URL, {}, format="json")
        invalid = admin_client.post(LIST_URL, {"email": "not-an-email"}, format="json")
        unknown = admin_client.post(LIST_URL, {"email": "nobody@plane.so"}, format="json")

        assert missing.status_code == status.HTTP_400_BAD_REQUEST
        assert invalid.status_code == status.HTTP_400_BAD_REQUEST
        assert unknown.status_code == status.HTTP_400_BAD_REQUEST

    def test_rejects_duplicate_admin(self, admin_client, admin_user):
        response = admin_client.post(LIST_URL, {"email": admin_user.email}, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert InstanceAdmin.objects.filter(user=admin_user).count() == 1

    def test_admin_removes_another_admin_but_not_self(self, admin_client, instance, admin_user):
        target = _make_user("second@plane.so", "second")
        membership = InstanceAdmin.objects.create(instance=instance, user=target, role=20)

        removed = admin_client.delete(DETAIL_URL.format(pk=membership.id))
        assert removed.status_code == status.HTTP_204_NO_CONTENT
        assert not InstanceAdmin.objects.filter(pk=membership.id).exists()

        own = InstanceAdmin.objects.get(instance=instance, user=admin_user)
        refused = admin_client.delete(DETAIL_URL.format(pk=own.id))
        assert refused.status_code == status.HTTP_400_BAD_REQUEST
        assert InstanceAdmin.objects.filter(pk=own.id).exists()

    def test_non_admin_cannot_manage_admins(self, instance, admin_user):
        target = _make_user("second@plane.so", "second")
        client = APIClient()
        client.force_authenticate(user=target)

        list_response = client.get(LIST_URL)
        add_response = client.post(LIST_URL, {"email": target.email}, format="json")

        assert list_response.status_code == status.HTTP_403_FORBIDDEN
        assert add_response.status_code == status.HTTP_403_FORBIDDEN
