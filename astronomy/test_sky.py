import unittest
from datetime import date

from sky import bounds, calculate, clearance, ephem, horizon, phase_name
from terrain import angle, np, sample


class TerrainTests(unittest.TestCase):
    def test_interpolation(self):
        self.assertEqual(sample(np.array([[1, 2], [3, 4]]), .5, .5), 2.5)
        self.assertLess(angle(100, 100, np.array([1000]))[0], 0)
        line = [0]*3600
        line[-1] = 10
        self.assertAlmostEqual(horizon(line, 359.95), 5)

    def test_high_resolution(self):
        line = [0]*7200
        line[-1] = 12
        line[1720] = 21
        self.assertAlmostEqual(horizon(line, 359.975), 6)
        self.assertAlmostEqual(horizon(line, 86), 21)
        self.assertAlmostEqual(horizon(line, 360), 0)

    def test_disk(self):
        line = [15]*3600
        self.assertEqual(clearance(line, 42, 15, .25), (15.25, .25, 0, -.25))
        line[421] = 17
        self.assertLess(clearance(line, 42, 15.5, .25)[3], 0)

    def test_local_day(self):
        for day, hours in [(date(2026, 3, 29), 23), (date(2026, 10, 25), 25)]:
            start, end = bounds(day)
            self.assertEqual(end-start, hours*3600)

    def test_flat_and_blocked(self):
        data = dict(site=dict(lat=47, lon=9), observer=1300, horizon=[[0]]*3600)
        day = date(2026, 12, 25)
        result = calculate(data, day, ephem.Moon)
        self.assertTrue(result["visibleAtStart"])
        self.assertEqual(len(result["samples"]), 1440)
        times = lambda kind: [e["t"] for e in result["events"] if e["kind"] == kind]
        self.assertEqual(times("edge"), times("flat"))
        self.assertEqual(len(times("edge")), 2)
        data["horizon"] = [[89]]*3600
        result = calculate(data, day, ephem.Sun)
        self.assertFalse(times("edge"))
        self.assertEqual(len(times("flat")), 2)

    def test_crest(self):
        data = dict(site=dict(lat=47, lon=9), observer=1300,
                    horizon=[[40 if 1550 < i < 1600 else 0] for i in range(3600)])
        result = calculate(data, date(2026, 12, 25), ephem.Sun)
        self.assertEqual([event["up"] for event in result["events"] if event["kind"] == "edge"],
                         [True, False, True, False])

    def test_phase(self):
        full = ephem.next_full_moon("2026/12/1")
        self.assertEqual(phase_name(full), "Vollmond")


if __name__ == "__main__":
    unittest.main()
