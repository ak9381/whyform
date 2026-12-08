import json, unittest
from whyform.builder import fetch


class FdaExcerpt(unittest.TestCase):
    def test_fda_free_text_never_reaches_the_excerpt(self):
        doc = {'meta': {'results': {'total': 1}}, 'results': [{
            'recall_number': 'F-0001-2026', 'classification': 'Class I', 'report_date': '20260101',
            'recalling_firm': 'Acme Snacks', 'address_1': '1 Main St', 'reason_for_recall': 'Undeclared milk in Acme Bar',
            'product_description': 'Acme Bar 50 g, lot 123', 'openfda': {'brand': ['Acme']}}]}
        e = fetch._excerpt('https://api.fda.gov/food/enforcement.json', json.dumps(doc).encode())
        for word in ('Acme', 'Main St', 'Undeclared', 'lot 123'):
            self.assertNotIn(word, e)
        self.assertIn('F-0001-2026', e)
        self.assertIn('"reason_for_recall": "<text>"', e)

    def test_other_hosts_keep_the_plain_excerpt(self):
        self.assertEqual(fetch._excerpt('https://schema.org/Offer', b'x' * 3000), 'x' * fetch.EXCERPT)

    def test_unparseable_fda_text_keeps_nothing(self):
        self.assertEqual(fetch._excerpt('https://api.fda.gov/food/enforcement.json', b'Acme <html>'), '')
