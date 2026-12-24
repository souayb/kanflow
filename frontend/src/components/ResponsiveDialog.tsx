import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type Props = {
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
  drawer?: boolean;
  dismissOutside?: boolean;
};

export default function ResponsiveDialog({ labelledBy, onClose, children, drawer, dismissOutside }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);

  // Keep the dialog independent of the sidebar's visibility and the workspace's stacking context.
  return createPortal(
    <dialog ref={ref} aria-labelledby={labelledBy}
      className={drawer ? 'kf-drawer' : 'kf-dialog custom-scrollbar'}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => {
        if (!dismissOutside || event.target !== event.currentTarget) return;
        const { left, top, right, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) onClose();
      }}>
      {children}
    </dialog>,
    document.body,
  );
}
