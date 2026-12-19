"""Lots and bags (FR-PUR-05, 06, FR-INV-01): list, detail, status changes, permissions, privacy, CSV."""

import pytest


def lot_by_no(api, lot_no: str) -> dict:
    items = api.get("/api/stock/lots", pageSize=500).json()["items"]
    return next(item for item in items if item["lotNo"] == lot_no)


def test_list_shape_and_numbers(login):
    body = login("tariqul").get("/api/stock/lots", pageSize=500).json()
    assert body["total"] == 28 == len(body["items"])
    lot = next(item for item in body["items"] if item["id"] == "lot-38")
    assert lot["lotNo"] == "L-26601"
    assert lot["germinationPct"] == 82.4
    assert lot["bulkKg"] == "3.920"  # kg strings, 3 decimals (SRS 6.1)
    assert lot["packetsLeft"] == 526
    assert lot["bags"] == 2
    assert lot["supplier"] is not None  # the owner sees suppliers


def test_paging_and_search(login):
    api = login("tariqul")
    first = api.get("/api/stock/lots", page=1, pageSize=10).json()
    second = api.get("/api/stock/lots", page=2, pageSize=10).json()
    assert first["total"] == second["total"] == 28
    assert len(first["items"]) == 10
    assert {item["id"] for item in first["items"]}.isdisjoint(item["id"] for item in second["items"])
    found = api.get("/api/stock/lots", q="L-26601").json()
    assert [item["id"] for item in found["items"]] == ["lot-38"]


def test_retest_due_filter(login):
    body = login("tariqul").get("/api/stock/lots", status="retest_due", pageSize=500).json()
    assert sorted(item["lotNo"] for item in body["items"]) == ["L-26603", "L-26606", "L-26607", "L-26608", "L-26617"]


def test_status_filter(login):
    stopped = login("tariqul").get("/api/stock/lots", status="stopped").json()
    assert [item["id"] for item in stopped["items"]] == ["lot-84"]


def test_detail(login):
    detail = login("tariqul").get("/api/stock/lots/lot-84").json()
    assert detail["status"] == "stopped"
    assert detail["arrivalsList"] and detail["bagsList"]
    # Newest test first, and only the first is the current one.
    tested = [test["testedOn"] for test in detail["tests"]]
    assert tested == sorted(tested, reverse=True)
    assert [test["latest"] for test in detail["tests"]][:1] == [True]
    assert detail["history"][0]["by"] == "Rubina Yasmin"


def test_unknown_lot_is_404(login):
    response = login("tariqul").get("/api/stock/lots/lot-nope")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_stop_and_reopen_a_lot(login):
    api = login("rubina")
    stopped = api.post("/api/stock/lots/lot-38/status", {"status": "stopped", "note": "Germination check pending"})
    assert stopped.status_code == 200, stopped.text
    assert stopped.json()["status"] == "stopped"
    assert lot_by_no(api, "L-26601")["status"] == "stopped"

    again = api.post("/api/stock/lots/lot-38/status", {"status": "stopped", "note": "Same again"})
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "BAD_STATUS"

    reopened = api.post("/api/stock/lots/lot-38/status", {"status": "open", "note": "Retest passed"})
    assert reopened.status_code == 200
    history = api.get("/api/stock/lots/lot-38/status-history").json()
    assert [event["toStatus"] for event in history][:2] == ["open", "stopped"]
    assert history[0]["by"] == "Rubina Yasmin"

    detail = api.get("/api/stock/lots/lot-38").json()
    assert any("Retest passed" in entry["text"] for entry in detail["history"])


def test_recalled_lot_can_only_reopen(login):
    api = login("rubina")
    assert api.post("/api/stock/lots/lot-38/status", {"status": "recalled", "note": "Farmer complaints"}).status_code == 200
    refused = api.post("/api/stock/lots/lot-38/status", {"status": "stopped", "note": "Try to stop"})
    assert refused.status_code == 409


@pytest.mark.parametrize("note", ["", "ok"])
def test_status_change_needs_a_note(login, note):
    response = login("rubina").post("/api/stock/lots/lot-38/status", {"status": "stopped", "note": note})
    assert response.status_code == 422
    assert "note" in response.json()["error"]["details"]["fields"]


def test_status_change_needs_purchasing_edit(login):
    response = login("karim").post("/api/stock/lots/lot-38/status", {"status": "stopped", "note": "Store keeper tries"})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"


def test_lots_need_stock_view(login):
    response = login("officer").get("/api/stock/lots")
    assert response.status_code == 403


def test_qc_officer_never_sees_suppliers_and_gets_bangla(login):
    api = login("rubina", lang="bn")
    lot = api.get("/api/stock/lots", q="L-26601").json()["items"][0]
    assert lot["supplier"] is None
    assert lot["variety"]["code"] is None
    assert lot["crop"]["name"] not in ("", "Tomato")  # the Bangla crop name


def test_bags(login):
    body = login("tariqul").get("/api/stock/bags", pageSize=500).json()
    assert body["total"] == 104
    bag = body["items"][0]
    assert {"bagNo", "lot", "kg", "location", "fifoRank"} <= bag.keys()
    one_lot = login("tariqul").get("/api/stock/bags", lotId="lot-38").json()
    assert one_lot["total"] >= 2
    assert {item["lot"]["id"] for item in one_lot["items"]} == {"lot-38"}


def test_csv_export(login):
    response = login("tariqul").get("/api/stock/lots", format="csv")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert response.content.startswith(b"\xef\xbb\xbf")  # UTF-8 BOM for Excel
    assert b"\r\n" in response.content
    assert response.text.lstrip("\ufeff").splitlines()[0].startswith("Lot")


def test_csv_needs_reports_export(login):
    response = login("rubina").get("/api/stock/lots", format="csv")
    assert response.status_code == 403
