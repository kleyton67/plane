# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from datetime import timedelta

from django.db import migrations, models


def backfill_time_range(apps, schema_editor):
    """Existing entries only stored minutes: anchor them at their creation time."""
    IssueWorkLog = apps.get_model("db", "IssueWorkLog")
    for worklog in IssueWorkLog.objects.all().iterator():
        duration = worklog.duration if worklog.duration and worklog.duration > 0 else 1
        worklog.ended_at = worklog.created_at
        worklog.started_at = worklog.created_at - timedelta(minutes=duration)
        worklog.save(update_fields=["started_at", "ended_at"])


class Migration(migrations.Migration):
    dependencies = [
        ("db", "0127_cycleautomation"),
    ]

    operations = [
        migrations.AddField(
            model_name="issueworklog",
            name="started_at",
            field=models.DateTimeField(null=True, blank=True),
        ),
        migrations.AddField(
            model_name="issueworklog",
            name="ended_at",
            field=models.DateTimeField(null=True, blank=True),
        ),
        migrations.RunPython(backfill_time_range, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="issueworklog",
            name="started_at",
            field=models.DateTimeField(),
        ),
        migrations.AlterField(
            model_name="issueworklog",
            name="ended_at",
            field=models.DateTimeField(),
        ),
    ]
