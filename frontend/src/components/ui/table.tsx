import * as React from "react";

import { cn } from "../../lib/utils";
import "./table.css";

/**
 * Table primitives. `TableCard` keeps the rounded card + horizontal scroll
 * container so narrow screens scroll instead of clipping the last columns.
 */

export function TableCard({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "overflow-x-auto rounded-2xl border border-border bg-card shadow-card",
        className,
      )}
      {...props}
    />
  );
}

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <table className={cn("w-full text-sm", className)} {...props} />;
}

export function THead({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      className={cn("[&_tr]:border-b [&_tr]:border-border [&_tr]:bg-muted/70", className)}
      {...props}
    />
  );
}

export function TBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("divide-y divide-border", className)} {...props} />;
}

interface ThProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  align?: "left" | "right" | "center";
}

export function Th({ className, align = "left", ...props }: ThProps) {
  return (
    <th
      scope="col"
      className={cn(
        "whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground",
        align === "right" && "text-right",
        align === "center" && "text-center",
        align === "left" && "text-left",
        className,
      )}
      {...props}
    />
  );
}

interface TdProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  mobileLabel?: string;
}

export function Td({ mobileLabel, children, className, ...props }: TdProps) {
  return (
    <td className={cn("px-4 py-3", className)} {...props}>
      {mobileLabel ? (
        <>
          <span className="cell-label" aria-hidden="true">{mobileLabel}</span>
          <div className="min-w-0">{children}</div>
        </>
      ) : children}
    </td>
  );
}
