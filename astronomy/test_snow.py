import unittest
from datetime import datetime, timezone
from snow import snapshot


class SnowTests(unittest.TestCase):
    def test_missing_height_band(self):
        with self.assertRaises(ValueError):
            snapshot([dict(altitude=h, cm=5) for h in [958, 1690]], datetime.now(timezone.utc))

    def test_curve(self):
        measurements = [dict(altitude=h, cm=cm) for h, cm in [(958, 0), (1310, 8), (1690, 4), (2162, 34)]]
        result = snapshot(measurements, datetime.now(timezone.utc))
        self.assertEqual(result['curve'], [[958, 0], [1310, .6], [1690, .6], [2162, 1]])
