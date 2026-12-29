/**
 * Every `import { Select } from "antd"` of the app comes here (vite.config.js aliases "antd" to this file).
 * Everything else is antd itself, re-exported as it is. Only <Select> is replaced by one that lists the options
 * the user picks most on top of the dropdown (customers, items, brokers, suppliers, transporters ...), so nothing
 * has to be changed in the screens. See frequentSelectStore.js for how a pick is counted.
 *
 * What it does to a dropdown:
 * - 6 or more options, not "tags" / "combobox" mode: the (up to 8) most used options come first, marked with a star;
 *   the rest keep their own order. An "All" / empty option stays on top.
 * - The order is taken when the dropdown is focused (and after a pick, once it has closed), so the list does not
 *   jump around under the mouse while it is open - e.g. while picking several in a multiple Select.
 * - A dropdown whose order has a meaning (the rate list, oldest contract first) opts out: <Select frequentFirst={false} />
 */
import { createElement, cloneElement, forwardRef, useEffect, useRef, useState, Children, isValidElement } from "react";
import { Select as AntSelect } from "antd/es";
import { MIN_OPTIONS, getRanks, recordSelection, scopeOf, valueKey } from "./frequentSelectStore";

export * from "antd/es";

const FREQUENT_CLASS = "dms-frequent-option";

const isAllLike = (v) => v === "" || v === null || v === undefined || String(v).toLowerCase() === "all";

/** pinned ("All"), then the most used in their rank order, then the rest as they were; null = nothing to change */
const arrange = (items, valueOf, ranks) => {
  const pinned = [];
  const top = [];
  const rest = [];
  items.forEach((item) => {
    const v = valueOf(item);
    const r = ranks.get(valueKey(v));
    if (isAllLike(v)) pinned.push(item);
    else if (r !== undefined) top.push({ item, r });
    else rest.push(item);
  });
  if (!top.length) return null;
  top.sort((a, b) => a.r - b.r);
  return { pinned, top: top.map((x) => x.item), rest };
};

const withStar = (className) => (className ? `${className} ${FREQUENT_CLASS}` : FREQUENT_CLASS);

const orderOptions = (options, ranks) => {
  // option groups ({ label, options: [...] }) keep their order
  if (options.some((o) => !o || typeof o !== "object" || Array.isArray(o.options) || !("value" in o))) return options;
  const a = arrange(options, (o) => o.value, ranks);
  if (!a) return options;
  return [...a.pinned, ...a.top.map((o) => ({ ...o, className: withStar(o.className) })), ...a.rest];
};

const orderChildren = (children, ranks) => {
  const list = Children.toArray(children);
  if (list.length < MIN_OPTIONS) return children;
  // <Select.OptGroup> / anything that is not a plain <Select.Option value=...> keeps its order
  if (!list.every((c) => isValidElement(c) && c.props && "value" in c.props)) return children;
  const a = arrange(list, (c) => c.props.value, ranks);
  if (!a) return children;
  return [
    ...a.pinned,
    ...a.top.map((c) => cloneElement(c, { className: withStar(c.props.className) })),
    ...a.rest,
  ];
};

const FrequentSelect = forwardRef(function FrequentSelect(props, ref) {
  const { frequentFirst, options, children, mode, id, placeholder, onSelect, onFocus, ...rest } = props;
  const [, rerender] = useState(0);
  const snap = useRef({ scope: undefined, ranks: null });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const count = options ? options.length : Children.count(children);
  const on = frequentFirst !== false && mode !== "tags" && mode !== "combobox";
  const scope = on ? scopeOf(id, placeholder) : null;
  if (snap.current.scope !== scope) snap.current = { scope, ranks: getRanks(scope) };

  const refresh = () => {
    snap.current = { scope, ranks: getRanks(scope) };
    rerender((n) => n + 1);
  };

  const handleFocus = (e) => {
    if (scope) refresh();
    if (onFocus) onFocus(e);
  };

  const handleSelect = (value, option) => {
    if (scope) {
      recordSelection(scope, value);
      // a single Select closes after the pick: show the new order the next time it opens
      if (mode !== "multiple") setTimeout(() => alive.current && refresh(), 300);
    }
    if (onSelect) onSelect(value, option);
  };

  let shownOptions = options;
  let shownChildren = children;
  if (scope && snap.current.ranks && count >= MIN_OPTIONS) {
    if (options) shownOptions = orderOptions(options, snap.current.ranks);
    else if (children != null) shownChildren = orderChildren(children, snap.current.ranks);
  }

  return createElement(
    AntSelect,
    { ...rest, ref, id, placeholder, mode, options: shownOptions, onSelect: handleSelect, onFocus: handleFocus },
    shownChildren,
  );
});

FrequentSelect.displayName = "Select";
FrequentSelect.Option = AntSelect.Option;
FrequentSelect.OptGroup = AntSelect.OptGroup;
FrequentSelect.SECRET_COMBOBOX_MODE_DO_NOT_USE = AntSelect.SECRET_COMBOBOX_MODE_DO_NOT_USE;
FrequentSelect._InternalPanelDoNotUseOrYouWillBeFired = AntSelect._InternalPanelDoNotUseOrYouWillBeFired;

export { FrequentSelect as Select };
