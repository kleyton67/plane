# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Django imports
from django.db.models import Count, Sum

# Third Party imports
from rest_framework import status
from rest_framework.response import Response

# Module imports
from .. import BaseViewSet
from plane.app.permissions import ROLE, WorkSpaceBasePermission, allow_permission
from plane.app.serializers import (
    IssueWorkLogTimesheetSerializer,
    ProjectLiteSerializer,
    UserLiteSerializer,
)
from plane.db.models import IssueWorkLog, Project, User, WorkspaceMember
from plane.utils.issue_filters import date_filter, issue_filters


# Only the parameters a timesheet can be sliced by. `issue_filters` also maps
# work-item fields (state, labels, cycle...) that do not exist on a worklog.
TIMESHEET_FILTERS = ("logged_by", "project", "started_at")


class WorkspaceWorkLogViewSet(BaseViewSet):
    """Read-only timesheets for a workspace.

    Lists worklogs filterable by member, project and period, plus an aggregated
    summary grouped by member, project and day. Workspace admins see every
    project of the workspace; other members only the projects they belong to.
    """

    permission_classes = [WorkSpaceBasePermission]
    model = IssueWorkLog
    serializer_class = IssueWorkLogTimesheetSerializer

    def _is_workspace_admin(self):
        # Computed once per request: the queryset is built for the list and once
        # more for each aggregate in `summary`.
        if not hasattr(self, "_workspace_admin"):
            self._workspace_admin = WorkspaceMember.objects.filter(
                workspace__slug=self.kwargs.get("slug"),
                member=self.request.user,
                role=ROLE.ADMIN.value,
                is_active=True,
            ).exists()
        return self._workspace_admin

    def get_queryset(self):
        queryset = super().get_queryset().filter(
            workspace__slug=self.kwargs.get("slug"),
            project__archived_at__isnull=True,
        )
        # A member only reads the projects they belong to; a workspace admin
        # reads the whole workspace without having to join every project.
        if not self._is_workspace_admin():
            queryset = queryset.filter(
                project__project_projectmember__member=self.request.user,
                project__project_projectmember__is_active=True,
            )
        return (
            queryset.select_related("logged_by", "project", "issue").order_by("-created_at").distinct()
        )

    def _filtered_queryset(self, request):
        # Keep only the supported params so an unsupported one cannot reach the ORM.
        params = {
            key: request.query_params[key]
            for key in ("logged_by", "project")
            if key in request.query_params
        }
        queryset = self.get_queryset().filter(**issue_filters(params, "GET"))
        if "started_at" in request.query_params:
            date_terms = request.query_params["started_at"].split(",")
            date_query = {}
            date_filter(date_query, "started_at__date", date_terms)
            queryset = queryset.filter(**date_query)
        return queryset

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER], level="WORKSPACE")
    def list(self, request, slug):
        return self.paginate(
            order_by="-started_at",
            request=request,
            queryset=self._filtered_queryset(request),
            on_results=lambda worklogs: IssueWorkLogTimesheetSerializer(worklogs, many=True).data,
        )

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER], level="WORKSPACE")
    def summary(self, request, slug):
        worklogs = self._filtered_queryset(request)

        totals = worklogs.aggregate(total_minutes=Sum("duration"), total_worklogs=Count("id"))

        by_user = list(
            worklogs.values("logged_by")
            .annotate(total_minutes=Sum("duration"), worklog_count=Count("id"))
            .order_by("-total_minutes")
        )
        users = {
            str(user.id): UserLiteSerializer(user).data
            for user in User.objects.filter(id__in=[row["logged_by"] for row in by_user])
        }
        for row in by_user:
            row["logged_by"] = str(row["logged_by"])
            row["logged_by_detail"] = users.get(row["logged_by"])

        by_project = list(
            worklogs.values("project")
            .annotate(total_minutes=Sum("duration"), worklog_count=Count("id"))
            .order_by("-total_minutes")
        )
        projects = {
            str(project.id): ProjectLiteSerializer(project).data
            for project in Project.objects.filter(id__in=[row["project"] for row in by_project])
        }
        for row in by_project:
            row["project"] = str(row["project"])
            row["project_detail"] = projects.get(row["project"])

        by_date = list(
            worklogs.values("started_at__date")
            .annotate(total_minutes=Sum("duration"), worklog_count=Count("id"))
            .order_by("-started_at__date")
        )
        for row in by_date:
            day = row.pop("started_at__date")
            row["date"] = day.isoformat() if hasattr(day, "isoformat") else str(day)

        return Response(
            {
                "total_minutes": totals["total_minutes"] or 0,
                "total_worklogs": totals["total_worklogs"] or 0,
                "by_user": by_user,
                "by_project": by_project,
                "by_date": by_date,
            },
            status=status.HTTP_200_OK,
        )
