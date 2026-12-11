# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Contract tests for the pages tree.

``GET /pages/tree/`` returns every accessible, non-archived page of the project
with its parent so the client can render the hierarchy. ``POST
/pages/<page_id>/move/`` re-parents a page, refusing cycles and cross-project
parents. Pages can also be created directly under a parent.
"""

from uuid import uuid4

import pytest
from rest_framework import status
from rest_framework.test import APIClient

from plane.db.models import Page, Project, ProjectMember, ProjectPage, User, WorkspaceMember

TREE_URL = "/api/workspaces/{slug}/projects/{project_id}/pages/tree/"
LIST_URL = "/api/workspaces/{slug}/projects/{project_id}/pages/"
REPARENT_URL = "/api/workspaces/{slug}/projects/{project_id}/pages/{page_id}/reparent/"


@pytest.fixture(autouse=True)
def _no_background_tasks(mock_celery):
    """Page creation and move schedule background work; keep the broker out of it."""


@pytest.fixture
def project(db, workspace, create_user):
    project = Project.objects.create(name="Docs Project", identifier="DOC", workspace=workspace, created_by=create_user)
    ProjectMember.objects.create(project=project, member=create_user, workspace=workspace, role=20)
    return project


@pytest.fixture
def second_project(db, workspace, create_user):
    project = Project.objects.create(
        name="Other Project", identifier="OTH", workspace=workspace, created_by=create_user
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
    client = APIClient()
    client.force_authenticate(user=member)
    return client


def _page(workspace, project, owner, name="Page", parent=None, access=Page.PUBLIC_ACCESS, **kwargs):
    page = Page.objects.create(workspace=workspace, owned_by=owner, access=access, name=name, parent=parent, **kwargs)
    ProjectPage.objects.create(workspace=workspace, project=project, page=page)
    return page


def _ids_by_parent(response):
    return {str(row["id"]): str(row["parent"]) if row["parent"] else None for row in response.data}


@pytest.mark.contract
@pytest.mark.django_db
class TestPageTree:
    def test_tree_returns_every_page_with_its_parent(self, session_client, workspace, project, create_user):
        root = _page(workspace, project, create_user, name="Root")
        child = _page(workspace, project, create_user, name="Child", parent=root)

        response = session_client.get(TREE_URL.format(slug=workspace.slug, project_id=project.id))

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        assert _ids_by_parent(response) == {str(root.id): None, str(child.id): str(root.id)}

    def test_tree_nests_children_under_their_parent(self, session_client, workspace, project, create_user):
        root = _page(workspace, project, create_user, name="Root")
        child = _page(workspace, project, create_user, name="Child", parent=root)
        grandchild = _page(workspace, project, create_user, name="Grandchild", parent=child)

        response = session_client.get(TREE_URL.format(slug=workspace.slug, project_id=project.id))

        parents = {str(row["id"]): str(row["parent"]) if row["parent"] else None for row in response.data}
        assert parents[str(root.id)] is None
        assert parents[str(child.id)] == str(root.id)
        assert parents[str(grandchild.id)] == str(child.id)

    def test_tree_excludes_other_projects(self, session_client, workspace, project, second_project, create_user):
        own = _page(workspace, project, create_user, name="Own")
        foreign = _page(workspace, second_project, create_user, name="Foreign")

        response = session_client.get(TREE_URL.format(slug=workspace.slug, project_id=project.id))

        ids = [str(row["id"]) for row in response.data]
        assert str(own.id) in ids
        assert str(foreign.id) not in ids

    def test_tree_hides_private_pages_of_others(self, session_client, workspace, project, member):
        public = _page(workspace, project, member, name="Shared")
        private = _page(workspace, project, member, name="Private", access=Page.PRIVATE_ACCESS)

        response = session_client.get(TREE_URL.format(slug=workspace.slug, project_id=project.id))

        ids = [str(row["id"]) for row in response.data]
        assert str(public.id) in ids
        assert str(private.id) not in ids

    def test_tree_excludes_archived_pages(self, session_client, workspace, project, create_user):
        live = _page(workspace, project, create_user, name="Live")
        archived = _page(workspace, project, create_user, name="Archived", archived_at="2026-01-01")

        response = session_client.get(TREE_URL.format(slug=workspace.slug, project_id=project.id))

        ids = [str(row["id"]) for row in response.data]
        assert str(live.id) in ids
        assert str(archived.id) not in ids

    def test_list_still_returns_roots_only(self, session_client, workspace, project, create_user):
        root = _page(workspace, project, create_user, name="Root")
        _page(workspace, project, create_user, name="Child", parent=root)

        response = session_client.get(LIST_URL.format(slug=workspace.slug, project_id=project.id))

        ids = [str(row["id"]) for row in response.data]
        assert ids == [str(root.id)]


@pytest.mark.contract
@pytest.mark.django_db
class TestPageNestedCreate:
    def test_create_page_under_a_parent(self, session_client, workspace, project, create_user):
        parent = _page(workspace, project, create_user, name="Parent")

        response = session_client.post(
            LIST_URL.format(slug=workspace.slug, project_id=project.id),
            {"name": "Child", "parent": str(parent.id)},
            format="json",
        )

        assert response.status_code == status.HTTP_201_CREATED, getattr(response, "data", None)
        page = Page.objects.get(pk=response.data["id"])
        assert page.parent_id == parent.id

    def test_create_rejects_parent_from_another_project(
        self, session_client, workspace, project, second_project, create_user
    ):
        foreign_parent = _page(workspace, second_project, create_user, name="Foreign")

        response = session_client.post(
            LIST_URL.format(slug=workspace.slug, project_id=project.id),
            {"name": "Child", "parent": str(foreign_parent.id)},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert not Page.objects.filter(name="Child").exists()


@pytest.mark.contract
@pytest.mark.django_db
class TestPageMove:
    def test_move_page_under_a_new_parent(self, session_client, workspace, project, create_user):
        parent = _page(workspace, project, create_user, name="Parent")
        page = _page(workspace, project, create_user, name="Page")

        response = session_client.post(
            REPARENT_URL.format(slug=workspace.slug, project_id=project.id, page_id=page.id),
            {"parent_id": str(parent.id)},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        page.refresh_from_db()
        assert page.parent_id == parent.id

    def test_move_page_to_the_root(self, session_client, workspace, project, create_user):
        parent = _page(workspace, project, create_user, name="Parent")
        page = _page(workspace, project, create_user, name="Page", parent=parent)

        response = session_client.post(
            REPARENT_URL.format(slug=workspace.slug, project_id=project.id, page_id=page.id),
            {"parent_id": None},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        page.refresh_from_db()
        assert page.parent_id is None

    def test_move_accepts_a_new_sort_order(self, session_client, workspace, project, create_user):
        parent = _page(workspace, project, create_user, name="Parent")
        page = _page(workspace, project, create_user, name="Page")

        response = session_client.post(
            REPARENT_URL.format(slug=workspace.slug, project_id=project.id, page_id=page.id),
            {"parent_id": str(parent.id), "sort_order": 80000},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        page.refresh_from_db()
        assert page.sort_order == 80000

    def test_move_rejects_a_descendant_as_parent(self, session_client, workspace, project, create_user):
        root = _page(workspace, project, create_user, name="Root")
        child = _page(workspace, project, create_user, name="Child", parent=root)
        grandchild = _page(workspace, project, create_user, name="Grandchild", parent=child)

        response = session_client.post(
            REPARENT_URL.format(slug=workspace.slug, project_id=project.id, page_id=root.id),
            {"parent_id": str(grandchild.id)},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        root.refresh_from_db()
        assert root.parent_id is None

    def test_move_rejects_parent_from_another_project(
        self, session_client, workspace, project, second_project, create_user
    ):
        foreign_parent = _page(workspace, second_project, create_user, name="Foreign")
        page = _page(workspace, project, create_user, name="Page")

        response = session_client.post(
            REPARENT_URL.format(slug=workspace.slug, project_id=project.id, page_id=page.id),
            {"parent_id": str(foreign_parent.id)},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        page.refresh_from_db()
        assert page.parent_id is None

    def test_member_cannot_move_a_page_they_do_not_own(self, member_client, workspace, project, create_user):
        page = _page(workspace, project, create_user, name="Owner's page")

        response = member_client.post(
            REPARENT_URL.format(slug=workspace.slug, project_id=project.id, page_id=page.id),
            {"parent_id": None, "sort_order": 100},
            format="json",
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        page.refresh_from_db()
        assert page.sort_order != 100

    def test_project_admin_can_move_a_page_they_do_not_own(self, session_client, workspace, project, member):
        page = _page(workspace, project, member, name="Member's page")

        response = session_client.post(
            REPARENT_URL.format(slug=workspace.slug, project_id=project.id, page_id=page.id),
            {"parent_id": None, "sort_order": 12345},
            format="json",
        )

        assert response.status_code == status.HTTP_200_OK, getattr(response, "data", None)
        page.refresh_from_db()
        assert page.sort_order == 12345
