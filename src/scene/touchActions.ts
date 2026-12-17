// Round 108: context touch action buttons. Keyboard-only tap
// actions (F get in/out, G engine, B gear selector/flaps, plus the
// C camera / E interact / L gear / Y hazard gaps found in audit)
// get thumb-reachable buttons whose label follows the mode.
export interface TouchAction { code: string; label: string; aria: string }

const A = (code: string, label: string, aria: string): TouchAction => ({ code, label, aria });

export function touchActionButtons(mode: string): TouchAction[] {
  switch (mode) {
    case 'walk':
      return [
        A('KeyF', 'Get in', 'Get in a parked or stopped vehicle (F)'),
        A('KeyE', 'Talk', 'Talk or interact (E)'),
        A('KeyC', 'View', 'Switch first or third person view (C)'),
      ];
    case 'drive':
      return [
        A('KeyF', 'Get out', 'Get out of the vehicle (F)'),
        A('KeyG', 'Engine', 'Start or stop the engine (G)'),
        A('KeyB', 'Gear', 'Cycle gear selector P R N D M (B)'),
        A('KeyY', 'Hazard', 'Toggle hazard lights (Y)'),
        A('KeyC', 'View', 'Switch cockpit or chase camera (C)'),
      ];
    case 'helicopter':
      return [
        A('KeyF', 'Get out', 'Get out of the helicopter (F)'),
        A('KeyG', 'Engine', 'Start or stop the engine (G)'),
        A('KeyC', 'View', 'Switch helicopter camera view (C)'),
      ];
    case 'jet':
      return [
        A('KeyF', 'Get out', 'Get out of the aircraft (F)'),
        A('KeyG', 'Engine', 'Start or stop the engine (G)'),
        A('KeyB', 'Flaps', 'Cycle flaps (B)'),
        A('KeyL', 'Gear', 'Raise or lower landing gear (L)'),
        A('KeyC', 'View', 'Switch aircraft camera view (C)'),
      ];
    case 'race':
      return [A('KeyC', 'View', 'Switch cockpit or chase camera (C)')];
    default:
      return [];
  }
}
