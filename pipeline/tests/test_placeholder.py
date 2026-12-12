"""Phase 1: confirms the pipeline package imports. Real tests follow in Phase 2/3."""

import pipeline


def test_package_imports() -> None:
    assert pipeline is not None
