# ruff: noqa: D101, D102, INP001, PT009
"""Admin-password setup chooses a one-time suggestion or a confirmed private custom value."""

import importlib.util
import os
import pathlib
import sys
import unittest
from unittest.mock import patch

SCRIPTS = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
SPEC = importlib.util.spec_from_file_location(
    "artex_control", SCRIPTS / "artex_control.py"
)
if SPEC is None or SPEC.loader is None:
    raise ImportError
CONTROL = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CONTROL)


class AdminPasswordTests(unittest.TestCase):
    def test_accepts_suggested_password_without_echoing_it_in_notes(self) -> None:
        suggestion = "SuggestedPassword0123456789"
        prompts = []

        def answer(prompt: str, *, mask: bool) -> str:
            prompts.append((prompt, mask))
            return ""

        with (
            patch.dict(os.environ, {"ARTEX_ADMIN_PASSWORD": ""}),
            patch.object(CONTROL, "generate_password", return_value=suggestion),
            patch.object(CONTROL, "read_terminal_line", side_effect=answer),
            patch.object(CONTROL, "note") as note,
        ):
            chosen = CONTROL.choose_admin_password(interactive=True)
        self.assertEqual(chosen, suggestion)
        self.assertEqual(len(prompts), 1)
        self.assertTrue(prompts[0][1])
        self.assertIn(suggestion, prompts[0][0])
        self.assertFalse(note.called)

    def test_custom_password_is_masked_confirmed_and_retried_on_mismatch(self) -> None:
        custom = "CustomPassword12345"
        answers = iter(["too-short", custom, "different-password", custom, custom])

        def answer(_prompt: str, *, mask: bool) -> str:
            self.assertTrue(mask)
            return next(answers)

        with (
            patch.dict(os.environ, {"ARTEX_ADMIN_PASSWORD": ""}),
            patch.object(CONTROL, "read_terminal_line", side_effect=answer),
            patch.object(CONTROL, "note") as note,
        ):
            chosen = CONTROL.choose_admin_password(interactive=True)
        self.assertEqual(chosen, custom)
        self.assertGreaterEqual(note.call_count, 2)

    def test_noninteractive_setup_generates_without_a_prompt(self) -> None:
        with (
            patch.dict(os.environ, {"ARTEX_ADMIN_PASSWORD": ""}),
            patch.object(
                CONTROL, "generate_password", return_value="GeneratedPassword12345"
            ),
            patch.object(CONTROL, "read_terminal_line") as prompt,
        ):
            chosen = CONTROL.choose_admin_password(interactive=False)
        self.assertEqual(chosen, "GeneratedPassword12345")
        prompt.assert_not_called()

    def test_explicit_password_wins_without_prompt(self) -> None:
        with (
            patch.dict(os.environ, {"ARTEX_ADMIN_PASSWORD": "ExplicitPassword12345"}),
            patch.object(CONTROL, "read_terminal_line") as prompt,
        ):
            chosen = CONTROL.choose_admin_password(interactive=True)
        self.assertEqual(chosen, "ExplicitPassword12345")
        prompt.assert_not_called()


if __name__ == "__main__":
    unittest.main()
