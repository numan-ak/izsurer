import os
from pathlib import Path

import pytest

from izsurer.area import AreaGrid
from izsurer.data.synthetic import build_synthetic


@pytest.fixture(scope="session")
def synthetic_area(tmp_path_factory) -> AreaGrid:
    root: Path = tmp_path_factory.mktemp("areas") / "sentetik"
    build_synthetic(root, size=360)
    return AreaGrid.load(root)


@pytest.fixture(scope="session")
def scenario(synthetic_area):
    return synthetic_area.meta["scenarios"][0]


def db_dsn() -> str | None:
    return os.environ.get("IZSURER_TEST_DB")
