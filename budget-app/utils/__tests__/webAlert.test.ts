/**
 * @jest-environment jsdom
 */
import { webAlert } from '../webAlert';

const overlay = () => document.querySelector('[data-web-alert]');
const buttons = () => Array.from(document.querySelectorAll('[data-web-alert] button')) as HTMLButtonElement[];
const press = (label: string) => buttons().find((b) => b.textContent === label)!.click();
const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

afterEach(() => {
  // Drain anything a failed test left open.
  while (overlay()) {
    const b = buttons()[0];
    if (!b) break;
    b.click();
  }
});

describe('webAlert', () => {
  it('shows the title and message with an OK button by default', () => {
    webAlert('Saved', 'Your bill was added.');
    expect(overlay()?.textContent).toContain('Saved');
    expect(overlay()?.textContent).toContain('Your bill was added.');
    expect(buttons().map((b) => b.textContent)).toEqual(['OK']);
    press('OK');
    expect(overlay()).toBeNull();
  });

  it('runs only the pressed button, and puts cancel first', () => {
    const onCancel = jest.fn();
    const onDelete = jest.fn();
    webAlert('Delete Bill', 'Are you sure?', [
      { text: 'Delete', style: 'destructive', onPress: onDelete },
      { text: 'Cancel', style: 'cancel', onPress: onCancel },
    ]);
    expect(buttons().map((b) => b.textContent)).toEqual(['Cancel', 'Delete']);
    press('Delete');
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    expect(overlay()).toBeNull();
  });

  it('focuses cancel so Enter cannot confirm a destructive action by accident', () => {
    webAlert('Delete', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive' },
    ]);
    expect(document.activeElement?.textContent).toBe('Cancel');
    press('Cancel');
  });

  it('supports three buttons', () => {
    const picked: string[] = [];
    webAlert('Recurring bill', 'Change which ones?', [
      { text: 'Just this one', onPress: () => picked.push('one') },
      { text: 'All future', onPress: () => picked.push('all') },
      { text: 'Cancel', style: 'cancel', onPress: () => picked.push('cancel') },
    ]);
    expect(buttons()).toHaveLength(3);
    press('All future');
    expect(picked).toEqual(['all']);
  });

  it('treats Escape as cancel', () => {
    const onCancel = jest.fn();
    const onConfirm = jest.fn();
    webAlert('Leave?', undefined, [
      { text: 'Cancel', style: 'cancel', onPress: onCancel },
      { text: 'Leave', onPress: onConfirm },
    ]);
    escape();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(overlay()).toBeNull();
  });

  it('does not dismiss on Escape when a choice is required', () => {
    webAlert('Pick one', undefined, [{ text: 'A' }, { text: 'B' }]);
    escape();
    expect(overlay()).not.toBeNull();
    press('A');
  });

  it('queues alerts and shows them one at a time, in order', () => {
    const order: string[] = [];
    webAlert('First', undefined, [{ text: 'OK', onPress: () => order.push('first') }]);
    webAlert('Second', undefined, [{ text: 'OK', onPress: () => order.push('second') }]);
    expect(document.querySelectorAll('[data-web-alert]')).toHaveLength(1);
    expect(overlay()?.textContent).toContain('First');
    press('OK');
    expect(overlay()?.textContent).toContain('Second');
    press('OK');
    expect(order).toEqual(['first', 'second']);
    expect(overlay()).toBeNull();
  });
});
