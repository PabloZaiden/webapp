import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { CloseIcon, SelectField } from "../components";
import { useScreenFade } from "../screen-fade";
import type { SettingsCategory } from "../root-types";
import {
  filterSettingsSearchItems,
  type SettingsSearchOptions,
} from "./settings-search";

export interface SettingsLayoutProps {
  categories: readonly SettingsCategory[];
  category: string;
  onCategoryChange: (category: string) => void;
  search?: SettingsSearchOptions;
  children: ReactNode;
}

type PendingSettingTarget = {
  categoryId: string;
  targetId?: string;
  fallbackTargetId?: string;
  clearSearchOnArrival: boolean;
  focusOnArrival: boolean;
  nonce: number;
};

const SETTING_HIGHLIGHT_DURATION_MS = 1600;
const SETTING_TARGET_WAIT_MS = 1200;

function escapeCssAttributeValue(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function findVisibleSettingElement(root: HTMLElement, targetId: string | undefined): HTMLElement | null {
  if (!targetId) return null;
  const escaped = escapeCssAttributeValue(targetId);
  const byDataAttr = root.querySelectorAll<HTMLElement>(`[data-wapp-setting-id="${escaped}"]`);
  for (const element of byDataAttr) {
    if (!element.closest("[hidden]")) return element;
  }
  const byId = root.querySelector<HTMLElement>(`#${escaped}`);
  if (byId && !byId.closest("[hidden]")) return byId;
  return null;
}

function expandAncestorDetails(element: HTMLElement): void {
  let current: HTMLElement | null = element;
  while (current) {
    if (current instanceof HTMLDetailsElement && !current.open) {
      current.open = true;
    }
    current = current.parentElement;
  }
}

function focusSettingElement(element: HTMLElement): void {
  const focusable = element.querySelector<HTMLElement>(
    'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])',
  );
  if (focusable && !focusable.closest("[hidden]")) {
    focusable.focus({ preventScroll: true });
    return;
  }
  if (!element.hasAttribute("tabindex")) {
    element.setAttribute("tabindex", "-1");
    element.addEventListener("blur", () => {
      element.removeAttribute("tabindex");
    }, { once: true });
  }
  element.focus({ preventScroll: true });
}

export function SettingsLayout({ categories, category, onCategoryChange, search, children }: SettingsLayoutProps) {
  const outerContainer = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const contentRef = useScreenFade(category);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const resultButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const highlightedElementRef = useRef<HTMLElement | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const targetNonceRef = useRef(0);
  const previousCategoryRef = useRef(category);
  const pendingTargetRef = useRef<PendingSettingTarget | null>(null);
  const searchInputId = useId();
  const searchResultsId = useId();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null);
  const [pendingTarget, setPendingTarget] = useState<PendingSettingTarget | null>(null);
  pendingTargetRef.current = pendingTarget;

  const hasSearch = Boolean(search && search.items.length > 0);
  const useCombobox = search?.keyboardNavigation !== "native";
  const trimmedQuery = query.trim();
  const isSearching = hasSearch && trimmedQuery.length > 0;
  const searchPlaceholder = search?.placeholder ?? "Search settings";
  const searchEmptyMessage = search?.emptyMessage ?? "No matching settings.";

  const results = useMemo(
    () => (isSearching && search ? filterSettingsSearchItems(search.items, trimmedQuery, categories) : []),
    [categories, isSearching, search, trimmedQuery],
  );
  const categoryTitles = useMemo(
    () => new Map(categories.map((entry) => [entry.id, entry.title])),
    [categories],
  );

  const clampedActiveIndex = useCombobox ? Math.min(activeIndex, results.length - 1) : -1;
  const getOptionId = (index: number) => `${searchResultsId}-option-${index}`;
  const activeOptionId = isSearching && clampedActiveIndex >= 0 ? getOptionId(clampedActiveIndex) : undefined;

  function clearHighlight(): void {
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    if (highlightedElementRef.current) {
      highlightedElementRef.current.removeAttribute("data-wapp-setting-highlight");
      highlightedElementRef.current = null;
    }
  }

  function highlightAndScroll(element: HTMLElement, moveFocus: boolean): void {
    expandAncestorDetails(element);
    element.scrollIntoView({
      block: "center",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    if (moveFocus) {
      focusSettingElement(element);
    }
    clearHighlight();
    // Restart the CSS highlight animation when re-selecting the same setting.
    void element.offsetWidth;
    element.setAttribute("data-wapp-setting-highlight", "true");
    highlightedElementRef.current = element;
    highlightTimerRef.current = setTimeout(() => {
      if (highlightedElementRef.current === element) {
        element.removeAttribute("data-wapp-setting-highlight");
        highlightedElementRef.current = null;
      }
      highlightTimerRef.current = null;
    }, SETTING_HIGHLIGHT_DURATION_MS);
  }

  useEffect(() => clearHighlight, []);

  useEffect(() => {
    const categoryChanged = previousCategoryRef.current !== category;
    previousCategoryRef.current = category;
    if (!categoryChanged) return;
    const currentPending = pendingTargetRef.current;
    if (currentPending && currentPending.categoryId === category) return;
    contentRef.current?.scrollTo({ top: 0 });
    container.current?.scrollTo({ top: 0 });
  }, [category, contentRef]);

  useEffect(() => {
    if (!pendingTarget || pendingTarget.categoryId !== category) {
      return;
    }

    if (pendingTarget.clearSearchOnArrival && isSearching) {
      setQuery("");
      setSelectedResultId(null);
      return;
    }

    const { targetId, fallbackTargetId } = pendingTarget;

    let settled = false;
    let observer: MutationObserver | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const containerEl = container.current;
    const scrollHost = isNarrowLayout() ? containerEl : contentRef.current;

    const cleanup = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (scrollHost) {
        scrollHost.removeEventListener("wheel", cancelPending);
        scrollHost.removeEventListener("touchstart", cancelPending);
        scrollHost.removeEventListener("pointerdown", cancelPending);
      }
    };

    const finish = (element: HTMLElement | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (element) {
        highlightAndScroll(element, pendingTarget.focusOnArrival);
      } else {
        contentRef.current?.scrollTo({ top: 0 });
        containerEl?.scrollTo({ top: 0 });
        if (pendingTarget.focusOnArrival) {
          containerEl?.querySelector<HTMLSelectElement>(".wapp-settings-category-select select")?.focus({ preventScroll: true });
        }
      }
      setPendingTarget((current) => (current?.nonce === pendingTarget.nonce ? null : current));
    };

    const cancelPending = () => {
      if (settled) return;
      settled = true;
      cleanup();
      setPendingTarget((current) => (current?.nonce === pendingTarget.nonce ? null : current));
    };

    const frameId = requestAnimationFrame(() => {
      const contentEl = contentRef.current;
      if (!contentEl) {
        finish(null);
        return;
      }
      const immediate = findVisibleSettingElement(contentEl, targetId);
      if (immediate) {
        finish(immediate);
        return;
      }
      if (!targetId) {
        finish(findVisibleSettingElement(contentEl, fallbackTargetId));
        return;
      }

      if (scrollHost) {
        scrollHost.addEventListener("wheel", cancelPending, { passive: true, once: true });
        scrollHost.addEventListener("touchstart", cancelPending, { passive: true, once: true });
        scrollHost.addEventListener("pointerdown", cancelPending, { passive: true, once: true });
      }

      observer = new MutationObserver(() => {
        const match = findVisibleSettingElement(contentEl, targetId);
        if (match) finish(match);
      });
      observer.observe(contentEl, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "data-wapp-setting-id"],
      });

      timeoutId = setTimeout(() => {
        const fallback = findVisibleSettingElement(contentEl, targetId)
          ?? findVisibleSettingElement(contentEl, fallbackTargetId);
        finish(fallback);
      }, SETTING_TARGET_WAIT_MS);
    });

    return () => {
      cancelAnimationFrame(frameId);
      cleanup();
    };
  }, [category, pendingTarget, isSearching]);

  function isNarrowLayout(): boolean {
    if (typeof document !== "undefined" && document.documentElement.hasAttribute("data-wapp-mobile")) {
      return true;
    }
    const width = outerContainer.current?.clientWidth ?? container.current?.clientWidth;
    return width !== undefined ? width <= 800 : false;
  }

  function handleCategorySelect(nextCategory: string): void {
    setPendingTarget(null);
    setSelectedResultId(null);
    onCategoryChange(nextCategory);
  }

  function handleSearchResultSelect(index: number, keyboard: boolean): void {
    const item = results[index];
    if (!item) return;
    const narrow = isNarrowLayout();
    const nonce = ++targetNonceRef.current;
    if (useCombobox) setActiveIndex(index);
    setSelectedResultId(narrow ? null : item.id);
    setPendingTarget({
      categoryId: item.categoryId,
      targetId: item.targetId,
      fallbackTargetId: item.fallbackTargetId,
      clearSearchOnArrival: narrow,
      focusOnArrival: narrow && (useCombobox || keyboard),
      nonce,
    });
    if (item.categoryId !== category) {
      onCategoryChange(item.categoryId);
    }
  }

  function handleQueryChange(nextQuery: string): void {
    setPendingTarget(null);
    setQuery(nextQuery);
    setActiveIndex(0);
    if (!nextQuery.trim()) {
      setSelectedResultId(null);
    }
  }

  function handleSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    if (event.nativeEvent.isComposing || event.key === "Process") return;
    if (event.key === "Escape" && query.length > 0) {
      event.preventDefault();
      handleQueryChange("");
      return;
    }
    if (!useCombobox || !isSearching || results.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (clampedActiveIndex + 1) % results.length;
      setActiveIndex(next);
      const item = results[next];
      if (item) resultButtonRefs.current.get(item.id)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = (clampedActiveIndex - 1 + results.length) % results.length;
      setActiveIndex(next);
      const item = results[next];
      if (item) resultButtonRefs.current.get(item.id)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      handleSearchResultSelect(clampedActiveIndex, true);
    }
  }

  return (
    <div ref={outerContainer} className="wapp-settings-container">
      <div ref={container} className={`wapp-settings${hasSearch ? " wapp-settings-with-search" : ""}`}>
        <div className="wapp-settings-sidebar">
          {hasSearch ? (
            <div className="wapp-search wapp-settings-search">
              <label className="sr-only" htmlFor={searchInputId}>{searchPlaceholder}</label>
              <div className={`wapp-search-input-wrap${query.length > 0 ? " wapp-search-input-wrap--clearable" : ""}`}>
                <input
                  id={searchInputId}
                  ref={searchInputRef}
                  role={useCombobox ? "combobox" : "searchbox"}
                  aria-autocomplete={useCombobox ? "list" : undefined}
                  aria-expanded={useCombobox ? isSearching : undefined}
                  aria-controls={isSearching ? searchResultsId : undefined}
                  aria-activedescendant={activeOptionId}
                  value={query}
                  onChange={(event) => handleQueryChange(event.currentTarget.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={searchPlaceholder}
                  autoComplete="off"
                  spellCheck={false}
                />
                {query.length > 0 ? (
                  <button
                    type="button"
                    className="wapp-search-clear"
                    aria-label="Clear search"
                    onClick={() => {
                      handleQueryChange("");
                      searchInputRef.current?.focus();
                    }}
                  >
                    <CloseIcon />
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          {isSearching ? (
            <div
              id={searchResultsId}
              className="wapp-settings-search-results"
              role={useCombobox && results.length > 0 ? "listbox" : "region"}
              aria-label="Matching settings"
            >
              {results.length > 0 ? results.map((item, index) => {
                const subtitle = item.subtitle ?? categoryTitles.get(item.categoryId);
                const isSelected = selectedResultId === item.id && category === item.categoryId;
                const isHighlighted = index === clampedActiveIndex;
                return (
                  <button
                    key={item.id}
                    id={getOptionId(index)}
                    ref={!useCombobox ? undefined : (node) => {
                      if (node) resultButtonRefs.current.set(item.id, node);
                      else resultButtonRefs.current.delete(item.id);
                    }}
                    type="button"
                    role={useCombobox ? "option" : undefined}
                    tabIndex={useCombobox ? -1 : undefined}
                    aria-selected={useCombobox ? isHighlighted : undefined}
                    className={`wapp-settings-search-result${isHighlighted ? " active" : ""}`}
                    aria-current={isSelected ? "location" : undefined}
                    onClick={(event) => handleSearchResultSelect(index, event.detail === 0)}
                  >
                    <span className="wapp-settings-search-result-title">{item.title}</span>
                    {subtitle ? <small className="wapp-settings-search-result-subtitle">{subtitle}</small> : null}
                  </button>
                );
              }) : (
                <p className="wapp-settings-search-empty" role="status">{searchEmptyMessage}</p>
              )}
            </div>
          ) : (
            <>
              <nav className="wapp-settings-nav" aria-label="Settings categories">
                {categories.map(({ id, title, icon }) => (
                  <button key={id} type="button" aria-current={category === id ? "page" : undefined} onClick={() => handleCategorySelect(id)}>
                    {icon && <span className="wapp-settings-nav-icon" aria-hidden="true">{icon}</span>}
                    {title}
                  </button>
                ))}
              </nav>
              <div className="wapp-settings-category-select">
                <SelectField label="Category" value={category} onChange={(event) => handleCategorySelect(event.currentTarget.value)}>
                  {categories.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
                </SelectField>
              </div>
            </>
          )}
        </div>
        <div ref={contentRef} className={`wapp-settings-content${isSearching ? " wapp-settings-content-search-active" : ""}`}>
          {children}
        </div>
      </div>
    </div>
  );
}
