# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Python imports
import logging
from datetime import timedelta

# Third party imports
from celery import shared_task

# Django imports
from django.utils import timezone

# Module imports
from plane.db.models import Cycle, CycleAutomation
from plane.utils.exception_logger import log_exception

logger = logging.getLogger("plane.worker")


def cycle_name(automation: CycleAutomation, sequence: int) -> str:
    """`<default name> - <cycle id>`; the sequence is the id carried in the name."""
    return f"{automation.name} - {sequence}"


@shared_task
def create_scheduled_cycles():
    """Create the cycles that are due and re-arm their automations.

    Runs daily; a catch-up loop moves `next_run_at` past `now` so a missed run
    (worker down, deploy) cannot leave the automation permanently in the past.
    """
    now = timezone.now()
    automations = CycleAutomation.objects.filter(
        is_enabled=True,
        deleted_at__isnull=True,
        next_run_at__lte=now,
        project__archived_at__isnull=True,
    ).select_related("project", "workspace")

    for automation in automations:
        try:
            create_cycle_from_automation(automation, now)
        except Exception as error:
            # One broken automation must not block the rest of the batch.
            log_exception(error)


def create_cycle_from_automation(automation: CycleAutomation, now=None):
    now = now or timezone.now()
    interval = timedelta(days=automation.interval_days)
    start_date = automation.next_run_at
    end_date = start_date + interval

    sequence = automation.sequence + 1
    owner_id = automation.created_by_id or automation.project.created_by_id or automation.workspace.owner_id

    Cycle.objects.create(
        name=cycle_name(automation, sequence),
        project_id=automation.project_id,
        workspace_id=automation.workspace_id,
        start_date=start_date,
        end_date=end_date,
        owned_by_id=owner_id,
        timezone=automation.project.timezone,
    )

    automation.sequence = sequence
    automation.last_run_at = now
    automation.next_run_at = end_date
    while automation.next_run_at <= now:
        automation.next_run_at += interval
    automation.save(update_fields=["sequence", "last_run_at", "next_run_at", "updated_at"])

    return automation
