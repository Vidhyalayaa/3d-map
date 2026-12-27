# Helicopter controls and airport start

Implemented 29 November 2026. Helicopter mode streams the mapped Mahendranagar Airport area before spawning on the runway at ground level. The runway marker follows the OSM endpoints and width; centre markings and circular takeoff pad are gameplay graphics. Source evidence: [AIRPORT-SPAWN.md](AIRPORT-SPAWN.md).

- Click Helicopter to enter the cockpit at the airport. While flying, click Helicopter again or press C to switch cockpit/outside views without restarting.
- Circular cyclic or WASD: tilt forward/back/left/right.
- Q/E or yaw buttons: rotate left/right.
- Up/Down or Lift +/Lift −: collective climb/descent. Space also raises collective.
- Release controls: level gradually and settle into a gentle 1.4 m/s descent; momentum decays rather than stopping instantly. Lift up arrests descent and resumes climb.
- Restart: return to the airport with reset flight state. Escape/Exit: walk on the ground at the current location; clear nearby ground is chosen if a building is underneath.

Dynamics use a 120 Hz fixed step, rotor spool-up, tilt-generated planar acceleration, drag, assisted slow descent, yaw rate and collective. This is an assisted game model on flat local terrain, not a flight training simulator. Land below 4 m/s descent, below 5 m/s ground speed, and level. Holding full descent into the ground produces a hard-landing crash. Buildings use swept collision samples and body clearance. Unloaded sections hold the vehicle until streamed; the district boundary stops travel.

Crashes show the reason and offer Restart at airport or Continue on foot. Restart clears keys/cyclic and reloads the airport area if necessary.

Implementation: `src/scene/helicopterPhysics.ts`, `src/scene/explore.ts`, `src/ui/HelicopterControls.ts`, `src/main.ts`. Tests: `tests/helicopterPhysics.test.ts`, `tests/explore.test.ts`.

## Compact flight UI and model

The helicopter panel is a 276px corner flight deck with a 104px cyclic and separate lift/yaw buttons. The info button expands keyboard help; time and orbit-camera controls are hidden while flying. On narrow screens the deck reduces to 244px.

The locally authored light turbine model now uses a lofted ivory/graphite cabin with integrated glazing, window seals, door seams, turbine intakes and exhaust, tapered tail boom, stabilizers, tubular skids, articulated rotor hub, tapered blades and navigation lights. Main and tail rotor blur follows rotor RPM. No external model download or new dependency is required.

Flight visibility now starts atmospheric fog at 550m rather than 120m, with basic local scene geometry visible to 800m. Ground mode fog starts at 320m and geometry extends to 480m. Fine decorative details remain limited to 80m, and district data continues streaming locally.

## Pilot view

Cockpit view uses the helicopter position and full pitch/yaw/roll orientation, hiding the exterior shell to keep the windshield view unobstructed. A camera-relative 3D interior provides windshield framing, dashboard instruments and cyclic/collective controls. Instrument needles follow flight state. Switching to outside view restores the chase camera and visible exterior; Exit still disembarks locally.

## Live copilot monitor

The instrument panel is reduced to 80% width and height, keeping the windshield unchanged. The compact digital copilot monitor shows simulated ground speed (km/h), height above ground (m), vertical speed (m/s), true heading, rotor RPM as a percentage, cyclic forward/right input and lift command. Values come directly from the running HelicopterPhysics state and active controls, with display refresh capped at 10 Hz. The old static COM/NAV frequencies were removed. These are game simulation readings, not live aviation data.

## Progressive acceleration and cockpit clarity

Forward cyclic builds speed progressively through tilt-generated acceleration: about 25 km/h after 2 seconds, 72 after 6 seconds and 120 after 20 seconds with full input in the current game model. Quadratic aerodynamic drag limits cruise speed; release levels the helicopter and coasts, while opposite cyclic brakes before reversing. Shift adds additional tilt authority. Neutral descent is preserved.

Cockpit labels and digital values now use larger high-contrast text, mipmapped texture filtering and no bloom. Cabin materials are brighter and the centre windshield pillar thinner. Light pilot head stabilization reduces camera pitch/roll while accelerating, keeping the view ahead readable. Dashboard size remains compact.

## Compact cabin and map direction

Dashboard scale is now .67 in width/height (another16% narrower/shorter than .8), with a smaller glareshield, beveled panels, fasteners, gauge reflections and detailed grips/knobs.

The minimap stays north-up and labels N/E/S/W. The arrow follows actual horizontal velocity for helicopter/car, the jet travel vector, or actual walking displacement. Its caption shows Moving + compass direction/bearing, falling back to Facing when stopped. Sideways and reverse motion therefore point along travel rather than the vehicle nose. In overview it shows camera-view direction. Navigation unit tests cover axes, diagonals, drifting, reversing and stationary state.

## Walking circular control

Walking replaces the on-screen arrow pad with a spring-centred circular joystick. Drag forward/back/sideways relative to the viewing direction; smaller drags walk more slowly, diagonals are normalized. Release, pointer cancellation, loss of focus, hiding the page or changing modes clears movement. The joystick shares the existing circular-control implementation with separate labels and unique accessible descriptions. WASD, Shift and camera drag remain available.

## Walking boundaries

Walking now sweeps a 0.32m-radius body along each move in steps no larger than 0.1m, slides along blocked edges and cannot jump through thin fence/wall colliders during a slow frame. Buildings and registered barriers use full circle-versus-polygon contact rather than testing only the eye point.

Park collider ownership is retained per rendered group across streaming; loading an unrelated section no longer clears Central Park walls, and streamed park barriers use the stable world projection. Gate state removes only that park’s open gate band. Tests simulate running into the actual snapshot’s north wall, refreshing nearby data, and crossing the real west gate while closed/open. The live preview was also walked along the outside wall and into the fence.

## Tuk-tuk and motorbike rides

Tuk-tuk and Motorbike toolbar buttons spawn a ride on a nearby clear mapped road. The driving circle controls throttle (forward), braking/reverse (back), and steering (left/right). WASD/arrows also work; Space or Brake stops the vehicle. Exit returns to foot beside the current position. Wheels and steering animate; the bike rider and frame lean into turns. Assisted 120 Hz handling caps tuk-tuk speed near55km/h and motorbike speed near100km/h, with slower off-road/reverse limits.

Near-player labels now use horizontal distance: walking90mPOIs/120mroads(max6), riding150m/180m(max8), flight300m/350m(max10). Pinned destinations remain navigation targets. No altitude-based range expansion is used.

Static collision now includes rendered tree trunks, posts, pillars, shrubs, benches and tagged park fixtures. Colliders remain independent of graphics visibility. Nearby visible traffic uses cached capsule collision and yields to an approaching ground player. These are assisted game dynamics and collision, not a full rigid-body simulation.
