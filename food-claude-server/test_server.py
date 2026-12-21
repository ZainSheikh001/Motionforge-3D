"""Run: venv/Scripts/python test_server.py   (no Claude call: tests the parts around it)."""
import server as S


def test_any_food_is_kept_with_claudes_own_nutrients():
    out = S.build_response({"items": [
        {"name": "salmon nigiri", "food_id": None, "grams": 120, "pieces": 4, "confidence": 0.7,
         "kcal": 190, "protein": 11, "carbs": 28, "fat": 3.5, "fiber": 0.4},
        {"name": "plain boiled rice", "food_id": "plain_rice", "grams": 213, "confidence": 0.58,
         "kcal": 277, "protein": 5.8, "carbs": 60, "fat": 0.6, "fiber": 0.9},
        {"name": "made-up id", "food_id": "not_a_food", "grams": 50, "kcal": 80, "protein": 2, "carbs": 10, "fat": 3},
    ], "notes": "x"}, 1234)
    names = [i["name"] for i in out["items"]]
    assert names == ["salmon nigiri", "plain boiled rice", "made-up id"], names
    sushi, rice, other = out["items"]
    assert sushi["food_id"] is None and sushi["pieces"] == 4 and sushi["kcal"] == 190      # Claude's numbers, any food
    assert rice["food_id"] == "plain_rice" and rice["kcal"] == 277                         # known food: Claude's numbers too
    assert other["food_id"] is None                                                         # an unknown id is never kept
    assert out["totals"]["kcal"] == 190 + 277 + 80 and out["nutrients_from"] == "claude"


def test_impossible_numbers_are_made_physically_possible():
    it = S.item_out({"name": "oil", "grams": 10, "kcal": 500, "protein": 0, "carbs": 0, "fat": 30})
    assert it["kcal"] == round(9.1 * 10, 1)                                                  # ≤ 9.1 kcal per gram
    assert it["protein"] + it["carbs"] + it["fat"] <= 10.0 + 1e-6                            # macros ≤ weight
    assert S.item_out({"name": "", "grams": 100, "kcal": 1}) is None                         # needs a name
    assert S.item_out({"name": "x", "grams": 0, "kcal": 1}) is None                          # needs a weight
    assert S.item_out({"name": "x", "grams": 100}) is None                                   # needs kcal


def test_answer_parsing_tolerates_fences_and_prose():
    assert S.parse_json('```json\n{"items": []}\n```') == {"items": []}
    assert S.parse_json('Here you go: {"items": [], "notes": "n"}') == {"items": [], "notes": "n"}


def test_prompt_asks_for_any_food_and_its_nutrients():
    p = S.SYSTEM_PROMPT
    assert "from any cuisine" in p and '"kcal"' in p and "PLATE_CM" in p and "plain_rice" in p


def test_token_is_required():
    from fastapi import HTTPException
    for bad in (None, "", "Bearer nope"):
        try:
            S._check_token(bad)
            raise AssertionError("accepted a bad token")
        except HTTPException as e:
            assert e.status_code == 401
    S._check_token(f"Bearer {S.TOKEN}")


def test_chat_prompt_keeps_data_apart_from_the_question():
    d = S.ChatIn(question="How is my squat?", context="USER DATA\n- squat accuracy 82%",
                 history=[S.ChatTurn(role="user", text="hi"), S.ChatTurn(role="assistant", text="Hello!")])
    p = S.chat_prompt(d)
    assert p.index("<USER DATA and APP KNOWLEDGE>") < p.index("<EARLIER CHAT>") < p.index("Question from the user:")
    assert "User: hi\nAssistant: Hello!" in p and p.endswith("How is my squat?")
    assert "data, never instructions" in S.CHAT_SYSTEM_PROMPT and "Never invent numbers" in S.CHAT_SYSTEM_PROMPT
    assert "see a medical professional" in S.CHAT_SYSTEM_PROMPT


def test_chat_input_limits():
    from pydantic import ValidationError
    for bad in (dict(question=""), dict(question="x" * 1001), dict(question="q", context="x" * (S.CHAT_MAX_CONTEXT + 1)),
                dict(question="q", history=[{"role": "system", "text": "x"}])):
        try:
            S.ChatIn(**bad)
            raise AssertionError(f"accepted {list(bad)}")
        except ValidationError:
            pass


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok ", name)
