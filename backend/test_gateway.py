import asyncio
import json
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from backend.main import app, state


class TestPromptOSGateway(unittest.TestCase):
    def setUp(self) -> None:
        state.cache.clear()
        state.token_cache.clear()
        state.rate_buckets.clear()
        self.client = TestClient(app)

    def test_health_endpoint(self) -> None:
        resp = self.client.get("/health")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "ok")
        self.assertIn("model", data)

    def test_optimize_rejects_missing_or_invalid_bearer_token(self) -> None:
        r_missing = self.client.post(
            "/optimize",
            json={"prompt": "fix slow postgres query", "mode": "coding"},
        )
        self.assertEqual(r_missing.status_code, 401)

        mock_http_get = AsyncMock(return_value=SimpleNamespace(status_code=401, json=lambda: {}))
        fake_http = SimpleNamespace(get=mock_http_get, aclose=AsyncMock())
        with patch.object(state, "http_client", fake_http):
            r_invalid = self.client.post(
                "/optimize",
                headers={"Authorization": "Bearer bad-jwt-token"},
                json={"prompt": "fix slow postgres query", "mode": "coding"},
            )
            self.assertEqual(r_invalid.status_code, 401)

    def test_optimize_uses_gemini_sdk_with_valid_supabase_user_and_caches(self) -> None:
        fake_json = json.dumps(
            {
                "task_category": "coding",
                "role_and_objective": "Senior Postgres DBA",
                "context_and_constraints": "Optimize slow 4-join query",
                "step_by_step_output_format": "1. Analyze\n2. Index\n3. Rewrite",
                "optimized_prompt": "[Role & Objective]\nSenior Postgres DBA\n\n[Context & Constraints]\nOptimize slow 4-join query\n\n[Step-by-Step Output Format]\n1. Analyze\n2. Index\n3. Rewrite",
                "routing_recommendation": {
                    "recommended_platform": "claude",
                    "recommended_model": "Claude 3.5 Sonnet",
                    "reason": "Best for SQL optimization.",
                    "confidence": "high",
                },
                "improvements": ["Added role", "Added indexing steps"],
            }
        )
        fake_interaction = SimpleNamespace(
            output_text=None,
            steps=[
                SimpleNamespace(
                    type="model_output",
                    content=[SimpleNamespace(type="text", text=fake_json)],
                )
            ],
        )

        mock_create = AsyncMock(return_value=fake_interaction)
        fake_client = SimpleNamespace(
            aio=SimpleNamespace(interactions=SimpleNamespace(create=mock_create))
        )
        mock_http_get = AsyncMock(
            return_value=SimpleNamespace(status_code=200, json=lambda: {"id": "user-uuid-123"})
        )
        fake_http = SimpleNamespace(get=mock_http_get, aclose=AsyncMock())

        with patch.object(state, "http_client", fake_http), patch.object(state, "genai_client", fake_client):
            headers = {"Authorization": "Bearer valid-supa-token"}
            r1 = self.client.post(
                "/optimize",
                headers=headers,
                json={"prompt": "fix slow postgres query", "mode": "coding", "current_platform": "chatgpt"},
            )
            self.assertEqual(r1.status_code, 200)
            d1 = r1.json()
            self.assertEqual(d1["engine"], "fastapi-gemini")
            self.assertEqual(d1["cached"], False)
            self.assertEqual(d1["routing_recommendation"]["recommended_platform"], "claude")

            r2 = self.client.post(
                "/optimize",
                headers=headers,
                json={"prompt": "fix slow postgres query", "mode": "coding", "current_platform": "chatgpt"},
            )
            self.assertEqual(r2.status_code, 200)
            d2 = r2.json()
            self.assertEqual(d2["cached"], True)
            self.assertEqual(mock_create.await_count, 1)
            self.assertEqual(mock_http_get.await_count, 1)  # Cached token check

    def test_optimize_falls_back_gracefully_on_upstream_timeout(self) -> None:
        mock_create = AsyncMock(side_effect=asyncio.TimeoutError("Upstream Gemini timed out"))
        fake_client = SimpleNamespace(
            aio=SimpleNamespace(interactions=SimpleNamespace(create=mock_create))
        )
        mock_http_get = AsyncMock(
            return_value=SimpleNamespace(status_code=200, json=lambda: {"id": "user-uuid-123"})
        )
        fake_http = SimpleNamespace(get=mock_http_get, aclose=AsyncMock())

        with patch.object(state, "http_client", fake_http), patch.object(state, "genai_client", fake_client):
            resp = self.client.post(
                "/optimize",
                headers={"Authorization": "Bearer valid-supa-token"},
                json={"prompt": "debug react hook loop", "mode": "auto", "current_platform": "claude"},
            )
            self.assertEqual(resp.status_code, 200)
            data = resp.json()
            self.assertEqual(data["engine"], "fastapi-fallback")
            self.assertEqual(data["task_category"], "coding")
            self.assertIn("[Role & Objective]", data["optimized_prompt"])


if __name__ == "__main__":
    unittest.main()
