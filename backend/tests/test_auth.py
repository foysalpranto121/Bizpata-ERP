"""Login, sessions, tokens and the error envelope (FR-PLT-01, SRS 6.1)."""

import jwt


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert body["database"]["revision"]


def test_login_returns_token_and_session(login):
    api = login("tariqul")
    assert api.session["staff"]["id"] == "staff-1"
    assert api.session["permissions"] == ["*"]
    claims = jwt.decode(api.token, options={"verify_signature": False})
    assert claims["sub"] == "staff-1"
    assert claims["iss"] == "bizpata-erp"
    assert claims["jti"]


def test_me_matches_login(login):
    api = login("rubina")
    me = api.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["staff"]["name"] == "Rubina Yasmin"
    assert "purchasing.edit" in me.json()["permissions"]


def test_wrong_password_is_401_with_error_envelope(client):
    response = client.post("/api/auth/login", json={"login": "tariqul", "password": "nope"})
    assert response.status_code == 401
    error = response.json()["error"]
    assert error["code"] == "UNAUTHORIZED"
    assert error["message"]


def test_unknown_login_is_the_same_401(client):
    response = client.post("/api/auth/login", json={"login": "nobody", "password": "demo"})
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"


def test_login_locks_after_too_many_wrong_passwords(client):
    for _ in range(5):
        assert client.post("/api/auth/login", json={"login": "karim", "password": "bad"}).status_code == 401
    locked = client.post("/api/auth/login", json={"login": "karim", "password": "demo"})
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "TOO_MANY_ATTEMPTS"
    assert locked.json()["error"]["details"]["retryAfterSeconds"] > 0
    # Other logins are not affected.
    assert client.post("/api/auth/login", json={"login": "rafiq", "password": "demo"}).status_code == 200


def test_swagger_token_endpoint(client):
    response = client.post("/api/auth/token", data={"username": "tariqul", "password": "demo"})
    assert response.status_code == 200
    assert response.json()["token_type"] == "bearer"
    assert response.json()["access_token"]


def test_missing_and_tampered_tokens_are_refused(client, login):
    assert client.get("/api/stock/lots").status_code == 401
    api = login("tariqul")
    head, payload, signature = api.token.split(".")
    tampered = f"{head}.{payload}.{signature[:-2]}xx"
    response = client.get("/api/stock/lots", headers={"Authorization": f"Bearer {tampered}"})
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"


def test_unknown_route_is_404_envelope(login):
    response = login("tariqul").get("/api/nothing-here")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_responses_carry_request_id_and_security_headers(client):
    response = client.get("/health", headers={"X-Request-ID": "abc-123"})
    assert response.headers["X-Request-ID"] == "abc-123"
    assert "X-Response-Time" in response.headers
    assert response.headers["X-Content-Type-Options"] == "nosniff"
