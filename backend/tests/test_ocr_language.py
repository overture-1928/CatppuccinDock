import subprocess
from unittest import TestCase
from unittest.mock import patch

from app.modules.hub.content.reader import recognize


def result(text, score):
    line = f"5\t1\t1\t1\t1\t1\t0\t0\t100\t100\t{score}\t{text}"
    return subprocess.CompletedProcess([], 0, stdout=("header\n"+line).encode())


class OcrLanguage(TestCase):
    @patch("app.modules.hub.content.reader.subprocess.run")
    def test_korean_with_high_confidence_needs_one_pass(self, run):
        run.return_value = result("한글 인식", 92)
        self.assertTrue(recognize(b"image")[1].endswith("한글 인식"))
        self.assertEqual(run.call_count, 1)

    @patch("app.modules.hub.content.reader.subprocess.run")
    def test_select_english_when_numbers_are_unreliable(self, run):
        run.side_effect = [result("580016", 53), result("Sample", 94)]
        self.assertTrue(recognize(b"image")[1].endswith("Sample"))
        self.assertIn("eng+kor", run.call_args.args[0])
        self.assertLessEqual(run.call_args.kwargs["timeout"], 25)

    @patch("app.modules.hub.content.reader.subprocess.run")
    def test_never_drop_most_text_or_discard_first_pass_on_timeout(self, run):
        for second in (result("A", 99), subprocess.TimeoutExpired("tesseract", 2)):
            run.side_effect = [result("원본 텍스트", 70), second]
            self.assertTrue(recognize(b"image")[1].endswith("원본 텍스트"))

    @patch("app.modules.hub.content.reader.subprocess.run")
    def test_empty_auto_layout_retries_block_layout(self, run):
        run.side_effect = [result("", 0), result("영수증", 91)]
        self.assertTrue(recognize(b"image")[1].endswith("영수증"))
        self.assertIn("--psm", run.call_args.args[0])

    def test_glyph_gap_and_word_boundary(self):
        from PIL import Image, ImageDraw
        from app.modules.hub.content.reader import join_syllables
        mask = Image.new("L", (120, 40))
        draw = ImageDraw.Draw(mask)
        for x in [0, 33, 90]:
            draw.rectangle((x, 0, x+29, 39), fill=255)
        self.assertTrue(join_syllables(mask, (0, 0, 30, 40), (33, 0, 30, 40)))
        self.assertFalse(join_syllables(mask, (33, 0, 30, 40), (90, 0, 30, 40)))
