import { Select as SelectPrimitive } from '@base-ui/react/select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { useMediaQuery } from '@/hooks/useMediaQuery';

/** Breakpoint `md` do Tailwind (768px). Abaixo disso o Select abre como bottom sheet. */
const MOBILE_MEDIA_QUERY = '(max-width: 767px)';

/**
 * Estado de abertura compartilhado com as partes internas (SelectContent precisa
 * saber `open` real para animar o BottomSheet e controlar a desmontagem do Portal
 * após a animação de saída; Base UI não expõe o store do Root).
 */
interface SelectOpenContextValue {
  isMobile: boolean;
  isSelectOpen: boolean;
  setSelectOpen: (open: boolean) => void;
  closePortal: () => void;
}

const SelectOpenContext = React.createContext<SelectOpenContextValue>({
  isMobile: false,
  isSelectOpen: false,
  setSelectOpen: () => {},
  closePortal: () => {},
});

/**
 * Wrapper controlável do Root: mantém o estado de abertura (quando não controlado
 * externamente) e o publica via contexto para o BottomSheet animar corretamente
 * em mobile (entrada/subida e saída/descida a cada abertura).
 */
function Select<Value = unknown>({
  open: openProp,
  onOpenChange,
  defaultOpen = false,
  actionsRef: actionsRefProp,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Root<Value>>) {
  const isMobile = useMediaQuery(MOBILE_MEDIA_QUERY);
  const internalActionsRef = React.useRef<SelectPrimitive.Root.Actions | null>(null);
  React.useImperativeHandle(
    actionsRefProp,
    () => ({
      unmount: () => {
        internalActionsRef.current?.unmount();
      },
      close: () => {
        internalActionsRef.current?.close();
      },
    }),
    []
  );

  const [uncontrolledOpen, setUncontrolledOpen] =
    React.useState(defaultOpen);
  const isControlled = openProp !== undefined;
  const isOpen = isControlled ? openProp : uncontrolledOpen;
  const [portalOpen, setPortalOpen] = React.useState(isOpen);
  const [prevIsOpen, setPrevIsOpen] = React.useState(isOpen);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isMobile && isOpen) {
      setPortalOpen(true);
    }
  }

  const handleOpenChange = React.useCallback(
    (open: boolean, details?: unknown) => {
      if (!isControlled) setUncontrolledOpen(open);
      if (open) setPortalOpen(true);
      onOpenChange?.(open, details as never);
    },
    [isControlled, onOpenChange]
  );

  const closePortal = React.useCallback(() => {
    setPortalOpen(false);
    internalActionsRef.current?.unmount();
  }, []);

  const contextValue = React.useMemo(
    () => ({ isMobile, isSelectOpen: isOpen, setSelectOpen: handleOpenChange, closePortal }),
    [isMobile, isOpen, handleOpenChange, closePortal]
  );

  return (
    <SelectOpenContext.Provider value={contextValue}>
      <SelectPrimitive.Root
        open={isMobile ? portalOpen : isOpen}
        onOpenChange={handleOpenChange}
        actionsRef={isMobile ? internalActionsRef : actionsRefProp}
        {...props}
      />
    </SelectOpenContext.Provider>
  );
}

function SelectGroup({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Group>) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />;
}

function SelectValue({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Value>) {
  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      className={cn('flex flex-1 items-center gap-2 text-left truncate min-w-0 overflow-hidden', className)}
      {...props}
    >
      {children}
    </SelectPrimitive.Value>
  );
}

function SelectTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger>) {
  const { isSelectOpen } = React.useContext(SelectOpenContext);
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        'flex h-10 w-full min-w-0 items-center justify-between rounded-xl border-2 border-ink bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-200 dark:hover:bg-neutral-300 dark:text-slate-50 gap-2 px-3 py-2 text-xs font-bold text-black focus:outline-hidden focus:ring-2 focus:ring-neo-blue transition-[box-shadow,border-color,background-color] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 select-none overflow-hidden',
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon
        render={
          <ChevronDown
            className={cn(
              'w-4 h-4 stroke-[2.5] shrink-0 transition-transform',
              isSelectOpen && 'rotate-180'
            )}
          />
        }
      />
    </SelectPrimitive.Trigger>
  );
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up"
      className={cn(
        'top-0 z-10 flex w-full cursor-default items-center justify-center bg-canvas py-1 text-black',
        className
      )}
      {...props}
    >
      <ChevronUp className="w-4 h-4 stroke-[2.5]" />
    </SelectPrimitive.ScrollUpArrow>
  );
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down"
      className={cn(
        'bottom-0 z-10 flex w-full cursor-default items-center justify-center bg-canvas py-1 text-black',
        className
      )}
      {...props}
    >
      <ChevronDown className="w-4 h-4 stroke-[2.5]" />
    </SelectPrimitive.ScrollDownArrow>
  );
}

function SelectContent({
  className,
  children,
  side = 'bottom',
  sideOffset = 4,
  align = 'center',
  alignOffset = 0,
  alignItemWithTrigger = false,
  sheetTitle,
  sheetIcon,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Popup> &
  Pick<
    React.ComponentProps<typeof SelectPrimitive.Positioner>,
    'align' | 'alignOffset' | 'side' | 'sideOffset' | 'alignItemWithTrigger'
  > & {
    sheetTitle?: string;
    sheetIcon?: React.ReactNode;
  }) {
  const { isMobile, isSelectOpen, setSelectOpen, closePortal } =
    React.useContext(SelectOpenContext);
  const isSelectOpenRef = React.useRef(isSelectOpen);

  React.useEffect(() => {
    isSelectOpenRef.current = isSelectOpen;
  }, [isSelectOpen]);

  const list = (
    <SelectPrimitive.List
      data-slot="select-list"
      className={isMobile ? 'px-2 pt-2 pb-4 space-y-0.5' : 'p-1 space-y-0.5'}
    >
      {children}
    </SelectPrimitive.List>
  );

  return (
    <SelectPrimitive.Portal>
      {isMobile ? (
        // Em mobile o Positioner vira display:contents: preserva o contexto
        // exigido por Popup/List, mas abandona o box posicionado por âncora.
        // O BottomSheet assume o posicionamento fixo no rodapé em largura cheia.
        <SelectPrimitive.Positioner
          side={side}
          sideOffset={sideOffset}
          align={align}
          alignOffset={alignOffset}
          alignItemWithTrigger={alignItemWithTrigger}
          className="contents!"
          style={{ position: 'static', transform: 'none', opacity: 1 }}
        >
          <BottomSheet
            open={isSelectOpen}
            onClose={() => setSelectOpen(false)}
            onExitComplete={() => {
              if (!isSelectOpenRef.current) {
                closePortal();
              }
            }}
            role="dialog"
            aria-modal="true"
            aria-label={sheetTitle}
            backdrop
            backdropClassName="z-[60] md:hidden"
            dragOnlyOnHandle
            id="mobile-select-sheet"
            className="fixed inset-x-0 bottom-0 w-full z-[70] md:hidden"
          >
            <div className="flex flex-col max-h-[80dvh] pb-[env(safe-area-inset-bottom)]">
              {sheetTitle ? (
                <div className="flex items-center gap-2 px-4 pb-3 border-b-2 border-ink/10 shrink-0">
                  {sheetIcon}
                  <h2 className="text-base font-extrabold tracking-tight text-black truncate">
                    {sheetTitle}
                  </h2>
                </div>
              ) : null}
              <SelectPrimitive.Popup
                data-slot="select-content"
                className={cn(
                  'relative overflow-x-hidden overflow-y-auto bg-paper text-black outline-hidden flex-1 min-h-0',
                  className,
                  // Overrides mobile por último: nenhuma restrição desktop (ex.: max-w-[...])
                  // pode encolher a largura do popup dentro do BottomSheet.
                  'w-full max-w-none min-w-0 rounded-none border-0'
                )}
                {...props}
              >
                {list}
              </SelectPrimitive.Popup>
            </div>
          </BottomSheet>
        </SelectPrimitive.Positioner>
      ) : (
        <SelectPrimitive.Positioner
          side={side}
          sideOffset={sideOffset}
          align={align}
          alignOffset={alignOffset}
          alignItemWithTrigger={alignItemWithTrigger}
          className="isolate z-50"
        >
          <SelectPrimitive.Popup
            data-slot="select-content"
            className={cn(
              'relative z-50 max-h-[min(24rem,var(--available-height))] min-w-(--anchor-width) overflow-x-hidden overflow-y-auto rounded-lg border-2 border-ink bg-canvas text-black outline-hidden origin-(--transform-origin) data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95',
              className
            )}
            {...props}
          >
            <SelectScrollUpButton />
            {list}
            <SelectScrollDownButton />
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      )}
    </SelectPrimitive.Portal>
  );
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.GroupLabel>) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn(
        'py-1.5 pr-8 pl-2 text-xs font-black uppercase tracking-wider text-neutral-600',
        className
      )}
      {...props}
    />
  );
}

function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {
  const { isMobile } = React.useContext(SelectOpenContext);
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        isMobile
          ? 'relative flex w-full cursor-pointer select-none items-center gap-2 rounded-xl min-h-12 py-3 pr-10 pl-3.5 text-sm font-bold border-2 border-transparent bg-transparent text-black outline-hidden hover:bg-neutral-100 data-selected:bg-neo-blue data-selected:text-white data-selected:border-ink data-selected:hover:bg-neo-blue data-disabled:pointer-events-none data-disabled:opacity-50 transition-colors text-left'
          : 'relative flex w-full cursor-pointer select-none items-center gap-2 rounded-lg py-1.5 pr-8 pl-2.5 text-xs font-bold outline-hidden focus-visible:ring-2 focus-visible:ring-neo-blue focus-visible:ring-inset hover:bg-neo-blue hover:text-white data-highlighted:bg-neo-blue data-highlighted:text-white data-selected:font-extrabold data-disabled:pointer-events-none data-disabled:opacity-50 transition-colors',
        className
      )}
      {...props}
    >
      <SelectPrimitive.ItemText
        data-slot="select-item-text"
        className="flex flex-1 items-center gap-2 whitespace-nowrap truncate"
      >
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        data-slot="select-item-indicator"
        render={
          <span
            className={cn(
              'pointer-events-none absolute flex size-4 items-center justify-center',
              isMobile ? 'right-3' : 'right-2'
            )}
          />
        }
      >
        <Check className="w-4 h-4 stroke-[2.5]" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn('-mx-1 my-1 h-px bg-neutral-200', className)}
      {...props}
    />
  );
}

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
};
