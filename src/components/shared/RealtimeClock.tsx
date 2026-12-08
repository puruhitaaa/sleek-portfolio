"use client";

import { useEffect, useState } from "react";
import { format } from "date-fns";

const RealTimeClock = () => {
  const [time, setTime] = useState<Date | null>(null);

  useEffect(() => {
    setTime(new Date());
    const intervalId = setInterval(() => {
      setTime(new Date());
    }, 1000);

    return () => clearInterval(intervalId);
  }, []);

  return (
    <span className="inline-block min-w-[17ch] tabular-nums" suppressHydrationWarning>
      {time ? format(time, "MMM d, h:mm:ss a") : "\u00A0"}
    </span>
  );
};

export default RealTimeClock;
