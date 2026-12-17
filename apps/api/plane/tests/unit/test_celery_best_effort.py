# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Broker outages must not turn foreground API requests into 500 errors."""

from unittest import mock

import pytest
from celery import Celery
from kombu.exceptions import OperationalError

from plane.celery import PlaneTask


@pytest.mark.unit
def test_task_publish_failure_is_logged_not_raised():
    app = Celery("plane-best-effort-test", task_cls=PlaneTask, broker="memory://")

    @app.task
    def sample_task():
        return None

    with (
        mock.patch("celery.app.task.Task.apply_async", side_effect=OperationalError("broker unavailable")),
        mock.patch("plane.celery.log_exception") as log_exception,
    ):
        assert sample_task.delay() is None

    log_exception.assert_called_once()


@pytest.mark.unit
def test_task_publish_other_errors_still_raise():
    app = Celery("plane-best-effort-test", task_cls=PlaneTask, broker="memory://")

    @app.task
    def sample_task():
        return None

    with mock.patch("celery.app.task.Task.apply_async", side_effect=ValueError("invalid payload")):
        with pytest.raises(ValueError):
            sample_task.delay()
