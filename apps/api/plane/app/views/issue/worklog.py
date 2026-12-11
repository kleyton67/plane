# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Third Party imports
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

# Module imports
from .. import BaseViewSet
from plane.app.permissions import ROLE, ProjectEntityPermission, issue_hidden_from_guest
from plane.app.serializers import IssueWorkLogSerializer
from plane.db.models import Issue, IssueWorkLog, Project, ProjectMember, WorkspaceMember


class IssueWorkLogViewSet(BaseViewSet):
    """Time logs for a single work item.

    Any active project member can read the worklogs of an issue. Entries can be
    changed or removed by the member who logged them, or by a project admin.
    """

    permission_classes = [ProjectEntityPermission]
    model = IssueWorkLog
    serializer_class = IssueWorkLogSerializer

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        # A restricted guest may only reach sub-resources of issues they created.
        if issue_hidden_from_guest(request, kwargs["slug"], kwargs["project_id"], kwargs["issue_id"]):
            raise PermissionDenied("You are not allowed to view this issue")

    def get_queryset(self):
        return (
            super()
            .get_queryset()
            .filter(workspace__slug=self.kwargs.get("slug"))
            .filter(project_id=self.kwargs.get("project_id"))
            .filter(issue_id=self.kwargs.get("issue_id"))
            .filter(
                project__project_projectmember__member=self.request.user,
                project__project_projectmember__is_active=True,
            )
            .select_related("logged_by")
            .order_by("-created_at")
            .distinct()
        )

    def _can_modify(self, worklog):
        if worklog.logged_by_id == self.request.user.id:
            return True

        project_membership = ProjectMember.objects.filter(
            project_id=worklog.project_id,
            workspace__slug=self.kwargs.get("slug"),
            member=self.request.user,
            is_active=True,
        )
        # Project admins can moderate every entry; a workspace admin who is part
        # of the project gets the same rights, matching `allow_permission`.
        if project_membership.filter(role=ROLE.ADMIN.value).exists():
            return True
        return (
            project_membership.exists()
            and WorkspaceMember.objects.filter(
                workspace__slug=self.kwargs.get("slug"),
                member=self.request.user,
                role=ROLE.ADMIN.value,
                is_active=True,
            ).exists()
        )

    def create(self, request, slug, project_id, issue_id):
        issue = Issue.objects.filter(pk=issue_id, workspace__slug=slug, project_id=project_id).first()
        if not issue:
            return Response({"error": "Work item not found."}, status=status.HTTP_404_NOT_FOUND)

        project = Project.objects.filter(pk=project_id, workspace__slug=slug).first()
        if not project:
            return Response({"error": "Project not found."}, status=status.HTTP_404_NOT_FOUND)

        if not project.is_time_tracking_enabled:
            return Response(
                {"error": "Time tracking is disabled for this project."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = IssueWorkLogSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save(
                issue_id=issue.id,
                project_id=project.id,
                workspace_id=issue.workspace_id,
                logged_by=request.user,
            )
            worklog = self.get_queryset().get(id=serializer.data.get("id"))
            return Response(IssueWorkLogSerializer(worklog).data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def partial_update(self, request, slug, project_id, issue_id, pk):
        worklog = self.get_queryset().filter(pk=pk).first()
        if not worklog:
            return Response({"error": "Worklog not found."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_modify(worklog):
            return Response(
                {"error": "Only the member who logged the time or a project admin can edit it."},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = IssueWorkLogSerializer(worklog, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            worklog = self.get_queryset().get(pk=pk)
            return Response(IssueWorkLogSerializer(worklog).data, status=status.HTTP_200_OK)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def destroy(self, request, slug, project_id, issue_id, pk):
        worklog = self.get_queryset().filter(pk=pk).first()
        if not worklog:
            return Response({"error": "Worklog not found."}, status=status.HTTP_404_NOT_FOUND)

        if not self._can_modify(worklog):
            return Response(
                {"error": "Only the member who logged the time or a project admin can delete it."},
                status=status.HTTP_403_FORBIDDEN,
            )

        worklog.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
