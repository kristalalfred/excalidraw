import { KEYS } from "@excalidraw/common";
import { useRef } from "react";

export const NameInput = ({
  name,
  label,
  className,
  onDone,
}: {
  name: string;
  label: string;
  className?: string;
  /** called once, with the new name if it's to be changed */
  onDone: (name: string | null) => void;
}) => {
  const isDoneRef = useRef(false);

  const finish = (value: string | null) => {
    if (!isDoneRef.current) {
      isDoneRef.current = true;
      const newName = value?.trim();
      onDone(newName && newName !== name ? newName : null);
    }
  };

  return (
    <input
      className={className}
      aria-label={label}
      defaultValue={name}
      maxLength={200}
      autoFocus
      onFocus={(event) => event.target.select()}
      onBlur={(event) => finish(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === KEYS.ENTER && !event.nativeEvent.isComposing) {
          finish(event.currentTarget.value);
        } else if (event.key === KEYS.ESCAPE) {
          finish(null);
        }
      }}
    />
  );
};
