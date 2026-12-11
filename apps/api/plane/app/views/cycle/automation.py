# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Python imports
from datetime import timedelta

# Django imports
from django.utils import timezone

# Third Party imports
from rest_framework import status
from rest_framework.response import Response

# Module imports
from .. import BaseViewSet
from plane.app.permissions import ProjectAdminPermission
from plane.app.serializers import CycleAutomationSerializer
from plane.db.models import CycleAutomation, Project


class CycleAutomationViewSet(BaseViewSet):
    """The single recurring-cycle configuration of a project.

    Only a project admin can read or change it. ``POST`` upserts, so the create
    cycle modal can save the automation in one request whether one already
    exists or not.
    """

    model = CycleAutomation
    serializer_class = CycleAutomationSerializer
    permission_classes = [ProjectAdminPermission]

    def get_queryset(self):
        return (
            super()
            .get_queryset()
            .filter(
                workspace__slug=self.kwargs.get("slug"),
                project_id=self.kwargs.get("project_id"),
            )
            .select_related("project", "workspace")
        )

    def create(self, request, slug, project_id):
        project = Project.objects.filter(pk=project_id, workspace__slug=slug).first()
        if not project:
            return Response({"error": "Project not found."}, status=status.HTTP_404_NOT_FOUND)

        instance = self.get_queryset().first()
        serializer = CycleAutomationSerializer(instance, data=request.data, partial=instance is not None)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        interval_days = serializer.validated_data.get("interval_days", instance.interval_days if instance else 7)
        next_run_at = timezone.now() + timedelta(days=interval_days)

        automation = serializer.save(
            project_id=project.id,
            workspace_id=project.workspace_id,
            next_run_at=next_run_at,
        )
        return Response(
            CycleAutomationSerializer(automation).data,
            status=status.HTTP_201_CREATED if instance is None else status.HTTP_200_OK,
        )

    def partial_update(self, request, slug, project_id, pk):
        automation = self.get_queryset().filter(pk=pk).first()
        if not automation:
            return Response({"error": "Cycle automation not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = CycleAutomationSerializer(automation, data=request.data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        interval_days = serializer.validated_data.get("interval_days", automation.interval_days)
        # Re-arm the schedule when the interval changes or when it was paused
        # for long enough that the next run already passed.
        if interval_days != automation.interval_days or automation.next_run_at <= timezone.now():
            serializer.save(next_run_at=timezone.now() + timedelta(days=interval_days))
        else:
            serializer.save()

        return Response(CycleAutomationSerializer(automation).data, status=status.HTTP_200_OK)
