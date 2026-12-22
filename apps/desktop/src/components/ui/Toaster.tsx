import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CircleAlert, Loader2 } from 'lucide-react';
import { dismissToast, subscribeToasts, type Toast } from '../../lib/toast';
import { DURATION, enterTransition } from '../../lib/motion';
import { useMotionPreference } from '../../lib/motionPreference';

const ENTER_EXIT = enterTransition(DURATION.base);

/** `aboveFooter` keeps the buttons at the bottom of an open drawer in reach. */
export function Toaster({ aboveFooter }: { aboveFooter: boolean }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const { reduced: reduceMotion } = useMotionPreference();

  useEffect(() => subscribeToasts(setToasts), []);

  if (typeof document === 'undefined') return null;

  const transition = reduceMotion ? { duration: 0 } : ENTER_EXIT;

  return createPortal(
    <div
      className={`fixed ${aboveFooter ? 'bottom-[4.5rem]' : 'bottom-4'} right-4 z-[300] flex flex-col-reverse gap-2 w-[min(20rem,calc(100vw-2rem))] pointer-events-none`}
    >
      <AnimatePresence>
        {toasts.map((item) => (
          <motion.div
            key={item.id}
            role="status"
            layout={!reduceMotion}
            initial={reduceMotion ? false : { opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }}
            transition={transition}
            onClick={() => dismissToast(item.id)}
            className="pointer-events-auto flex items-start gap-2 cursor-pointer rounded-xl border border-border bg-popover px-3 py-2.5 text-left text-xs text-popover-foreground shadow-2xl"
          >
            {item.kind === 'loading' ? (
              <Loader2 className="w-3.5 h-3.5 mt-px text-muted-foreground shrink-0 animate-spin" />
            ) : item.kind === 'error' ? (
              <CircleAlert className="w-3.5 h-3.5 mt-px text-rose-400 shrink-0" />
            ) : (
              <Check className="w-3.5 h-3.5 mt-px text-emerald-400 shrink-0" />
            )}
            <span className="min-w-0 break-words line-clamp-4">{item.message}</span>
            {item.action && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  item.action?.run();
                  dismissToast(item.id);
                }}
                className="ml-auto shrink-0 font-medium text-primary hover:underline"
              >
                {item.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>,
    document.body
  );
}
