import React, { forwardRef, useRef } from "react";
import { DatePicker } from "antd";
import dayjs from "dayjs";
import { formatDateInput } from "../utils/dateInputFormatter";

const AppDatePicker = forwardRef(
  ({ value, onChange, disabledDate, onTabComplete, ...props }, ref) => {
    const isFreshFocus = useRef(false);
    const hasAutoAdvanced = useRef(false); // ✅ NEW — double-fire rokne ke liye
    // True between the key-down and the key-up of an Enter pressed in this box (see handleKeyUp)
    const enterPressedHere = useRef(false);
    const wrapRef = useRef(null);
    // When the user last pressed the mouse inside the calendar popup
    const lastCalendarClick = useRef(0);

    // The date typed in the box, as a dayjs, when it is a complete valid date that may be used
    const typedDate = (input) => {
      const text = String(input.value || "");
      if (text.length !== 10) return null;
      const parsed = dayjs(text, "DD-MM-YYYY", true);
      if (!parsed.isValid() || (disabledDate && disabledDate(parsed))) return null;
      return parsed;
    };

    const handleChange = (date) => {
      onChange?.(date);
    };

    const handleFocus = (e) => {
      isFreshFocus.current = true;
      hasAutoAdvanced.current = false; // ✅ Reset on every fresh focus
      e.target.select();
    };

    const handleKeyDown = (e) => {
      const input = e.target;
      if (input.tagName !== "INPUT") return;

      if (e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        if (!hasAutoAdvanced.current) {
          // ✅ Sirf ek baar
          hasAutoAdvanced.current = true;
          onTabComplete?.();
        }
        return;
      }

      // Enter works like Tab: on to the next field (the move itself is made when Enter is RELEASED, see handleKeyUp)
      if (e.key === "Enter") {
        e.preventDefault();
        enterPressedHere.current = true;
        return;
      }

      if (["Backspace", "Delete", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        return;
      }

      if (!/^\d$/.test(e.key)) {
        e.preventDefault();
        return;
      }

      if (isFreshFocus.current) {
        input.value = "";
        isFreshFocus.current = false;
      }

      if (input.value.replace(/\D/g, "").length >= 8) {
        e.preventDefault();
      }
    };

    const handleKeyUp = (e) => {
      const input = e.target;
      if (input.tagName !== "INPUT") return;

      // Enter: keep a date that was typed but not taken yet, then move on like Tab. Only the release of an Enter that
      // was pressed in THIS box counts - the release of the Enter pressed in the field before lands here once the
      // cursor has moved, and would push it one field too far.
      if (e.key === "Enter") {
        if (!enterPressedHere.current) return;
        enterPressedHere.current = false;
        const parsed = typedDate(input);
        if (parsed && (!value || !dayjs(value).isSame(parsed, "day"))) onChange?.(parsed);
        if (!hasAutoAdvanced.current) {
          hasAutoAdvanced.current = true;
          onTabComplete?.();
        }
        return;
      }

      // Only typing (a digit, Backspace, Delete) formats / completes the date. The keyUp of any other key
      // (Tab - handled in keyDown, Enter, arrows, Shift ...) must not: the Enter pressed in the field before lands
      // here once the focus has moved, and a date that is already filled would be taken as just typed and the
      // cursor would jump on to the next field without stopping in this one.
      if (!/^\d$/.test(e.key) && e.key !== "Backspace" && e.key !== "Delete") return;

      const formatted = formatDateInput(input.value);
      if (formatted !== input.value) {
        input.value = formatted;
      }

      if (formatted.length === 10) {
        const parsed = dayjs(formatted, "DD-MM-YYYY", true);
        if (!parsed.isValid()) return;
        if (disabledDate && disabledDate(parsed)) {
          input.value = "";
          return;
        }
        onChange?.(parsed);

        // ✅ Auto-advance only once per fresh typing session
        if (!hasAutoAdvanced.current) {
          hasAutoAdvanced.current = true;
          onTabComplete?.();
        }
      }
    };

    // A day clicked in the calendar takes the cursor out of the box (it ends up on the page itself), so Enter / Tab
    // pressed next went nowhere. The box gets the cursor back when the calendar closes after a click in it.
    const handleOpenChange = (open) => {
      props.onOpenChange?.(open);
      if (!open && Date.now() - lastCalendarClick.current < 1500) {
        lastCalendarClick.current = 0;
        setTimeout(() => wrapRef.current?.querySelector("input")?.focus(), 0);
      }
    };

    return (
      <div
        ref={wrapRef}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        // the popup belongs to this component in the React tree, so its mouse events reach this box too
        onMouseDown={(e) => {
          if (e.target?.closest?.(".ant-picker-dropdown")) lastCalendarClick.current = Date.now();
        }}
      >
        <DatePicker
          ref={ref}
          {...props}
          onOpenChange={handleOpenChange}
          disabledDate={disabledDate}
          value={value}
          format="DD-MM-YYYY"
          inputReadOnly={false}
          allowClear
          onChange={handleChange}
          className="w-full"
        />
      </div>
    );
  },
);

export default AppDatePicker;
