import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from build_water_temps import nearest_ocean  # noqa: E402


def grid(land: set[tuple[int, int]]):
    lats = [-0.375, -0.125, 0.125, 0.375]
    lons = [0.125, 0.375, 0.625, 0.875]
    return (
        lats,
        lons,
        lambda i, j: (i, j) not in land,
        lambda i, j: [float(i * 10 + j)] * 12,
    )


class NearestOceanTest(unittest.TestCase):
    def test_spot_in_ocean_cell_uses_that_cell(self):
        temps, clat, clon, km = nearest_ocean(grid(set()), 0.1, 0.4)
        self.assertEqual((clat, clon), (0.125, 0.375))
        self.assertEqual(temps[0], 21.0)
        self.assertLess(km, 5)

    def test_land_cell_falls_back_to_nearest_water(self):
        land = {(2, 1), (2, 0), (1, 1)}
        _, clat, clon, km = nearest_ocean(grid(land), 0.125, 0.375)
        self.assertEqual((clat, clon), (0.125, 0.625))
        self.assertAlmostEqual(km, 27.8, delta=0.5)

    def test_returns_the_nearest_not_the_first_found(self):
        land = {(2, 1)}
        _, clat, clon, _ = nearest_ocean(grid(land), 0.13, 0.30)
        self.assertEqual((clat, clon), (0.125, 0.125))

    def test_no_water_within_range_gives_none(self):
        land = {(i, j) for i in range(4) for j in range(4)}
        self.assertIsNone(nearest_ocean(grid(land), 0.1, 0.4))

    def test_negative_longitudes_wrap(self):
        lats = [0.125]
        lons = [0.125 + 0.25 * k for k in range(1440)]
        g = (lats, lons, lambda i, j: True, lambda i, j: [float(j)] * 12)
        temps, _, clon, _ = nearest_ocean(g, 0.1, -0.1)
        self.assertEqual(clon, -0.125)
        self.assertEqual(temps[0], 1439.0)


if __name__ == "__main__":
    unittest.main()
