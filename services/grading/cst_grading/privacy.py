"""Content-free diagnostic boundary for this isolated service."""

import logging
import os
from collections.abc import Mapping

from cst_grading.contracts import ConfigurationError


def configure_logging(environ: Mapping[str, str] | None = None) -> None:
    """Reject vendor debug sinks and suppress HTTP/ADC debug payloads."""
    env = os.environ if environ is None else environ
    if any(key in env for key in ('GOOGLE_SDK_PYTHON_LOGGING_SCOPE', 'GRPC_TRACE', 'GRPC_VERBOSITY')):
        raise ConfigurationError()
    for name in ('httpx', 'httpcore', 'google', 'google.auth', 'urllib3', 'grpc'):
        logger = logging.getLogger(name)
        logger.setLevel(logging.CRITICAL + 1)
        logger.propagate = False
        if not any(isinstance(handler, logging.NullHandler) for handler in logger.handlers):
            logger.addHandler(logging.NullHandler())
