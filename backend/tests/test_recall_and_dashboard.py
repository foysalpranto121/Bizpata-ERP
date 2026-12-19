"""Recall tracing (FR-PUR-07) and the dashboard's Seed Lots & QC overview."""


def test_recall_by_lot(login):
    body = login("tariqul").get("/api/purchasing/recall", lotId="lot-38", pageSize=500).json()
    assert body["total"] == 81 == len(body["items"])
    assert body["summary"] == {"customers": 59, "districts": 13, "invoices": 75, "packets": 1054}
    row = body["items"][0]
    assert {"customer", "phone", "district", "orderId", "invoice", "date", "batch", "packets", "officer"} <= row.keys()
    dates = [item["date"] for item in body["items"]]
    assert dates == sorted(dates, reverse=True)


def test_recall_by_batch_is_a_subset(login):
    api = login("tariqul")
    by_lot = api.get("/api/purchasing/recall", lotId="lot-38", pageSize=500).json()
    batch = by_lot["items"][0]["batch"]
    batch_id = next(item["id"] for item in api.get("/api/stock/lots/lot-38").json()["batches"] if item["number"] == batch)
    by_batch = api.get("/api/purchasing/recall", batchId=batch_id, pageSize=500).json()
    assert 0 < by_batch["total"] < by_lot["total"]
    assert {item["batch"] for item in by_batch["items"]} == {batch}


def test_recall_needs_a_lot_or_batch(login):
    assert login("tariqul").get("/api/purchasing/recall").json() == {"items": [], "total": 0, "summary": None}


def test_recall_masks_phones_without_full_numbers(login):
    owner = login("tariqul").get("/api/purchasing/recall", lotId="lot-38").json()["items"][0]
    qc = login("rubina").get("/api/purchasing/recall", lotId="lot-38").json()["items"][0]
    assert "*" not in owner["phone"]
    assert qc["phone"] == f"{owner['phone'][:3]}*****{owner['phone'][-3:]}"


def test_recall_csv(login):
    response = login("tariqul").get("/api/purchasing/recall", lotId="lot-38", format="csv")
    assert response.status_code == 200
    lines = response.text.lstrip("\ufeff").split("\r\n")
    assert lines[0].startswith("Customer")
    assert len([line for line in lines if line]) == 82


def test_overview(login):
    body = login("tariqul").get("/api/qc/overview").json()
    assert body["lots"]["open"] == 27
    assert body["lots"]["stopped"] == 1
    assert body["retest"]["overdue"] == 1
    assert body["retest"]["dueSoon"] == 3
    assert body["germination"]["averagePct"] == 86.9  # mean of the 27 open lots' newest results
    assert body["germination"]["low"] == 1
    assert body["bulkKg"] == "1774.170"
    assert body["packetsLeft"] == 9273
    reasons = [item["reason"] for item in body["attention"]]
    assert reasons[0] == "stopped"
    assert "overdue" in reasons
    assert body["byCrop"] and body["recentTests"]


def test_overview_follows_writes(login):
    api = login("rubina")
    before = api.get("/api/qc/overview").json()
    api.post("/api/stock/lots/lot-38/status", {"status": "stopped", "note": "Hold for retest"})
    after = api.get("/api/qc/overview").json()
    assert after["lots"]["stopped"] == before["lots"]["stopped"] + 1
    assert after["lots"]["open"] == before["lots"]["open"] - 1


def test_overview_needs_stock_or_purchasing(login):
    assert login("officer").get("/api/qc/overview").status_code == 403
    assert login("karim").get("/api/qc/overview").status_code == 200


def test_snapshot(login):
    body = login("officer").get("/api/qc/snapshot").json()
    assert len(body["lots"]) == 28
    assert len(body["tests"]) == 57
    assert body["changes"][0]["id"].startswith("live-ch-")
