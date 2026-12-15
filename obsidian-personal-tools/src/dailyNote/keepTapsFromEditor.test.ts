import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { keepTapsFromEditor } from './keepTapsFromEditor';

/** An event that remembers whether a listener stopped it, as an editor above the widget would see. */
class TapEvent extends Event {
	stopped = false;

	override stopPropagation(): void {
		this.stopped = true;
		super.stopPropagation();
	}
}

/** Dispatches a cancelable `type` on a widget and returns the event after its listeners ran. */
function tap(type: string): TapEvent {
	const widget = new EventTarget();
	keepTapsFromEditor(widget);
	const event = new TapEvent(type, { bubbles: true, cancelable: true });
	widget.dispatchEvent(event);
	return event;
}

void describe('keepTapsFromEditor', () => {
	void it('stops every event of a tap at the widget, so the editor does not see it', () => {
		for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup']) {
			const event = tap(type);
			assert.equal(event.stopped, true, type);
		}
	});

	void it('cancels the default of mousedown, which would focus the editor and open the keyboard', () => {
		const event = tap('mousedown');
		assert.equal(event.defaultPrevented, true);
	});

	void it('keeps the default of the touch and pointer events, so the page still scrolls', () => {
		for (const type of ['pointerdown', 'touchstart', 'touchend']) {
			const event = tap(type);
			assert.equal(event.defaultPrevented, false, type);
		}
	});

	void it('lets the click through to the buttons and links of the widget', () => {
		const event = tap('click');
		assert.equal(event.stopped, false);
		assert.equal(event.defaultPrevented, false);
	});
});
