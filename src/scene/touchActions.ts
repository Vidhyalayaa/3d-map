// Round 108: context touch action buttons. Keyboard-only tap
// actions (F get in/out, G engine, B gear selector/flaps, plus the
// C camera / E interact / L gear / Y hazard gaps found in audit)
// get thumb-reachable buttons whose label follows the mode.
//
// Round 110: the deeper actions join them — K lock, U trunk,
// O workshop catalogue, Enter rent, R repair, T errand and
// I inventory ("Pack") — but only when the context makes them
// relevant, so the thumb row never clutters. Touch Enter rents;
// buying stays Shift+Enter on the keyboard (a stray tap must not
// spend the buy price). With no context supplied only the
// always-on buttons show (the R108 behaviour plus T/I, and K/U
// while driving your own vehicle).
export interface TouchAction { code: string; label: string; aria: string }

/** Round 110 relevance context, supplied by Explore.touchContext(). */
export interface TouchContext {
  /** Walk: a parked vehicle of yours / its key is at hand. */
  hasVehicle?: boolean;
  /** Walk: within hire range of a real workshop/garage POI. */
  nearWorkshop?: boolean;
  /** Your vehicle has repairable damage (repair cost > 0). */
  damaged?: boolean;
  /** A workshop hire offer is currently shown (O was tapped). */
  offerActive?: boolean;
  /** An errand is running, so T cancels instead of taking one. */
  errandActive?: boolean;
}

const A = (code: string, label: string, aria: string): TouchAction => ({ code, label, aria });

const lock = () => A('KeyK', 'Lock', 'Lock or unlock your vehicle (K)');
const trunk = () => A('KeyU', 'Trunk', 'Open or close the trunk (U)');
const repair = () => A('KeyR', 'Repair', 'Repair your damaged vehicle (R)');
const errand = (ctx: TouchContext) => A('KeyT', 'Errand',
  ctx.errandActive ? 'Cancel the current errand (T)' : 'Take a delivery or taxi errand (T)');
const pack = () => A('KeyI', 'Pack', 'Open inventory and save (I)');

export function touchActionButtons(mode: string, ctx: TouchContext = {}): TouchAction[] {
  switch (mode) {
    case 'walk': {
      const buttons = [
        A('KeyF', 'Get in', 'Get in a parked or stopped vehicle (F)'),
        A('KeyE', 'Talk', 'Talk or interact (E)'),
        A('KeyC', 'View', 'Switch first or third person view (C)'),
      ];
      if (ctx.hasVehicle) buttons.push(lock(), trunk());
      if (ctx.nearWorkshop) buttons.push(
        A('KeyO', 'Workshop', 'Browse vehicles to rent or buy at this workshop (O)'));
      if (ctx.offerActive) buttons.push(A('Enter', 'Rent',
        'Rent the shown vehicle for a day, or confirm the open catalogue (Enter; Shift+Enter buys, keyboard only)'));
      if (ctx.damaged) buttons.push(repair());
      buttons.push(errand(ctx), pack());
      return buttons;
    }
    case 'drive': {
      const buttons = [
        A('KeyF', 'Get out', 'Get out of the vehicle (F)'),
        A('KeyG', 'Engine', 'Start or stop the engine (G)'),
        A('KeyB', 'Gear', 'Cycle gear selector P R N D M (B)'),
        A('KeyY', 'Hazard', 'Toggle hazard lights (Y)'),
        A('KeyC', 'View', 'Switch cockpit or chase camera (C)'),
        lock(), trunk(),
      ];
      if (ctx.damaged) buttons.push(repair());
      buttons.push(errand(ctx), pack());
      return buttons;
    }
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
