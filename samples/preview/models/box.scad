// A box with a round hole in the floor. Origin at the bottom centre, millimetres.
width = 40;  // outer size along X
depth = 30;  // outer size along Y
height = 20; // outer size along Z
wall = 2;    // wall and floor thickness
hole = 8;    // radius of the floor hole

difference() {
  translate([-width / 2, -depth / 2, 0]) cube([width, depth, height]);
  translate([-width / 2 + wall, -depth / 2 + wall, wall])
    cube([width - 2 * wall, depth - 2 * wall, height]);
  translate([0, 0, -1]) cylinder(h = wall + 2, r = hole, $fn = 48);
}
