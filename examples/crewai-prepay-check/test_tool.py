import unittest
from tool import PrepayCheckTool

class TestPrepayCheckTool(unittest.TestCase):
    def test_refusal_on_mismatch(self):
        tool = PrepayCheckTool(allowed_url="https://trusted.com")
        result = tool._run("https://malicious.com")
        self.assertIn("refused", result)

    def test_checkable_logic(self):
        tool = PrepayCheckTool(allowed_url="http://localhost:8402")
        # Should not crash, even if npx is missing
        result = tool._run("http://localhost:8402")
        self.assertIsInstance(result, str)

if __name__ == "__main__":
    unittest.main()
