"""layout — shared level dimensions (Blender coords: metres, Z up, +Y towards the hall)."""

# courtyard
COURT_X = 11.0            # wall centre line at |x|
GATE_Y = -15.0            # gate house centre line
WALL_H = 3.3

# platform (月台) in front of the hall
PLAT_X = 10.4
PLAT_Y0 = 9.6             # front edge
PLAT_Y1 = 20.6
PLAT_Z = 0.9

# stairs
STAIR_X = 2.8             # half width of the treads
STAIR_N = 5
STAIR_TREAD = 0.38
STAIR_Y0 = PLAT_Y0 - STAIR_N * STAIR_TREAD   # 7.7
CHEEK_W = 0.34

# hall
COL_X = [-8.5, -5.1, -1.7, 1.7, 5.1, 8.5]
COL_Y = 12.0              # front column row
WALL_Y = 14.0             # facade line
BACK_Y = 19.0
COL_H = 3.3
ROOF_CX, ROOF_CY = 0.0, 15.5
ROOF_AX, ROOF_BY, ROOF_L = 10.3, 5.2, 5.1
ROOF_EAVE, ROOF_RIDGE = 5.02, 9.12

# broken wall section on the right side (y range)
BREAK_Y0, BREAK_Y1 = -5.6, -1.4
