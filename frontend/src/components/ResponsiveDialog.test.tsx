import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ResponsiveDialog from './ResponsiveDialog';

afterEach(cleanup);

it.each([false, true])('opens outside the clipped workspace and closes on unmount (drawer=%s)', drawer => {
  const showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  const close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
  HTMLDialogElement.prototype.showModal = showModal;
  HTMLDialogElement.prototype.close = close;
  const cancel = vi.fn();
  const { unmount } = render(
    <div className="workspace overflow-hidden">
      <ResponsiveDialog labelledBy="example" onClose={cancel} drawer={drawer}>
        <h2 id="example">Example</h2>
      </ResponsiveDialog>
    </div>,
  );
  const dialog = screen.getByRole('dialog', { name: 'Example' });
  expect(dialog.parentElement).toBe(document.body);
  expect(showModal).toHaveBeenCalledOnce();
  fireEvent(dialog, new Event('cancel', { cancelable:true }));
  expect(cancel).toHaveBeenCalledOnce();
  unmount();
  expect(close).toHaveBeenCalledOnce();
});
