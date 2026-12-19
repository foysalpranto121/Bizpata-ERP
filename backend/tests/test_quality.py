"""Quality tests (FR-PUR-05, 06): list, latest-only, recording with validation, and its effect on lots."""

from datetime import timedelta

from tests.conftest import TODAY


def new_test(**overrides) -> dict:
    body = {
        "lotId": "lot-38",
        "germinationPct": 91.25,
        "purityPct": 98.5,
        "moisturePct": 6.1,
        "testedOn": TODAY.isoformat(),
        "tester": "Rubina Yasmin",
        "retestOn": (TODAY + timedelta(days=90)).isoformat(),
        "note": "Routine retest",
    }
    return body | overrides


def test_list_and_latest(login):
    api = login("tariqul")
    everything = api.get("/api/purchasing/quality-tests", pageSize=500).json()
    latest = api.get("/api/purchasing/quality-tests", latest="1", pageSize=500).json()
    assert everything["total"] == 57
    assert latest["total"] == 28
    assert all(item["latest"] for item in latest["items"])
    days = [item["testedOn"] for item in everything["items"]]
    assert days == sorted(days, reverse=True)


def test_filter_by_lot_and_dates(login):
    api = login("tariqul")
    one_lot = api.get("/api/purchasing/quality-tests", lotId="lot-38").json()
    assert one_lot["total"] == 3
    assert {item["lot"]["id"] for item in one_lot["items"]} == {"lot-38"}
    recent = api.get("/api/purchasing/quality-tests", **{"from": (TODAY - timedelta(days=30)).isoformat()}).json()
    assert all(item["testedOn"] >= (TODAY - timedelta(days=30)).isoformat() for item in recent["items"])


def test_empty_filters_mean_no_filter(login):
    """The web app's pickers send ?lotId=&from= while nothing is chosen."""
    api = login("tariqul")
    tests = api.get("/api/purchasing/quality-tests", q="", lotId="", latest="", to="", format="", **{"from": ""})
    assert tests.status_code == 200, tests.text
    assert tests.json()["total"] == 57
    lots = api.get("/api/stock/lots", q=" ", cropId="", varietyId="", status="")
    assert lots.status_code == 200, lots.text
    assert lots.json()["total"] == 28
    assert api.get("/api/purchasing/quality-tests", latest="0").json()["total"] == 57


def test_bad_date_filter_is_422(login):
    response = login("tariqul").get("/api/purchasing/quality-tests", **{"from": "19-12-2026"})
    assert response.status_code == 422
    assert "from" in response.json()["error"]["details"]["fields"]


def test_record_a_test_updates_the_lot(login):
    api = login("rubina")
    created = api.post("/api/purchasing/quality-tests", new_test())
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["id"].startswith("qt-")
    assert body["germinationPct"] == 91.25
    assert body["latest"] is True

    lot = api.get("/api/stock/lots", q="L-26601").json()["items"][0]
    assert lot["germinationPct"] == 91.25
    assert lot["testedOn"] == TODAY.isoformat()
    assert lot["retestDue"] is False

    history = api.get("/api/stock/lots/lot-38").json()["history"]
    assert "germination" in history[0]["text"].lower()
    assert api.get("/api/purchasing/quality-tests", pageSize=500).json()["total"] == 58


def test_a_good_retest_clears_retest_due(login):
    api = login("rubina")
    due = {item["id"] for item in api.get("/api/stock/lots", status="retest_due", pageSize=500).json()["items"]}
    lot_id = sorted(due)[0]
    assert api.post("/api/purchasing/quality-tests", new_test(lotId=lot_id)).status_code == 201
    still_due = {item["id"] for item in api.get("/api/stock/lots", status="retest_due", pageSize=500).json()["items"]}
    assert lot_id not in still_due
    assert len(still_due) == len(due) - 1


def test_every_wrong_field_is_named(login):
    response = login("rubina").post(
        "/api/purchasing/quality-tests",
        new_test(
            lotId="lot-nope",
            germinationPct=101,
            purityPct=-1,
            moisturePct=6.123,
            testedOn=(TODAY + timedelta(days=1)).isoformat(),
            retestOn=TODAY.isoformat(),
            tester="R",
        ),
    )
    assert response.status_code == 422
    fields = response.json()["error"]["details"]["fields"]
    assert {"lotId", "germinationPct", "purityPct", "moisturePct", "testedOn", "tester"} <= fields.keys()


def test_retest_must_come_after_the_test(login):
    response = login("rubina").post("/api/purchasing/quality-tests", new_test(retestOn=TODAY.isoformat()))
    assert response.status_code == 422
    assert "retestOn" in response.json()["error"]["details"]["fields"]


def test_recording_needs_purchasing_edit(login):
    response = login("karim").post("/api/purchasing/quality-tests", new_test())
    assert response.status_code == 403


def test_tests_need_purchasing_view(login):
    assert login("officer").get("/api/purchasing/quality-tests").status_code == 403


def test_csv_export(login):
    response = login("tariqul").get("/api/purchasing/quality-tests", format="csv")
    assert response.status_code == 200
    assert response.text.lstrip("\ufeff").count("\r\n") == 58  # header + 57 tests
