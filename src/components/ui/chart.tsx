import { ComponentProps, ComponentType, createContext, CSSProperties, ReactNode, useContext, useId, useMemo } from "react"
import * as RechartsPrimitive from "recharts"

import { cn } from "@/lib/utils"

// Format: { THEME_NAME: CSS_SELECTOR }
// Dark themes are next-themes classes on <html> named <id>-dark; there is no bare "dark" class.
const THEMES = { light: "", dark: ':is(html[class$="-dark"], html[class*="-dark "])' } as const

export type ChartConfig = {
  [k in string]: {
    label?: ReactNode
    icon?: ComponentType
  } & (
    | { color?: string; theme?: never }
    | { color?: never; theme: Record<keyof typeof THEMES, string> }
  )
}

type ChartContextProps = {
  config: ChartConfig
}

const ChartContext = createContext<ChartContextProps | null>(null)

function useChart() {
  const context = useContext(ChartContext)

  if (!context) {
    throw new Error("useChart must be used within a <ChartContainer />")
  }

  return context
}

const SAFE_CHART_ID_RE = /^[a-zA-Z0-9_-]+$/
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const NAMED_COLOR_RE = /^[a-zA-Z]{3,25}$/
const CSS_VAR_ONLY_RE = /^var\(\s*--[a-zA-Z0-9_-]+\s*\)$/
const CSS_VAR_WITH_FALLBACK_RE = /^var\(\s*--[a-zA-Z0-9_-]+\s*,\s*([^)]+)\)$/
const CSS_VAR_TOKEN_RE = /var\(\s*--[a-zA-Z0-9_-]+\s*\)/g
const COLOR_FN_RE = /^(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(([^()]+)\)$/i
const COLOR_FN_SAFE_ARGS_RE = /^[\s0-9.,%/+-]+$/
const COLOR_FN_SAFE_UNITS_RE = /(?<=\d)(?:deg|rad|grad|turn)\b|\bnone\b/gi
const DANGEROUS_CSS_CHARS_RE = /[;{}<>\\'"`\n\r\0@]|\/\*|\*\//
const DANGEROUS_CSS_FUNCTIONS_RE = /(?:url|expression|image|image-set|attr|env|javascript)\s*\(|javascript:/i

/**
 * Validate that a chart ID only contains safe CSS attribute selector characters.
 */
function isValidChartId(id: string): boolean {
  return typeof id === "string" && id.length > 0 && id.length <= 128 && SAFE_CHART_ID_RE.test(id)
}

/**
 * Sanitize an arbitrary ID string into a CSS-selector-safe identifier.
 */
function sanitizeChartId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, "")
  return cleaned.length > 0 ? cleaned.slice(0, 120) : "default"
}

/**
 * Sanitize a ChartConfig key so it can only produce valid CSS custom property
 * names (`--color-<key>`) and cannot inject CSS syntax.
 */
function sanitizeChartKey(key: string): string | null {
  if (typeof key !== "string" || key.length === 0) {
    return null
  }
  const sanitized = key.replace(/[^a-zA-Z0-9_-]/g, "-")
  if (!/[a-zA-Z0-9]/.test(sanitized)) {
    return null
  }
  return sanitized
}

/**
 * Strictly validate CSS color values before interpolating into `<style>`.
 * Rejects CSS syntax terminators, HTML tags, newlines, `url(...)`, and any
 * non-color expression.
 */
function isValidCssColor(color: string, depth = 0): boolean {
  if (typeof color !== "string" || depth > 1) {
    return false
  }
  const trimmed = color.trim()
  if (trimmed.length === 0 || trimmed.length > 120) {
    return false
  }
  if (DANGEROUS_CSS_CHARS_RE.test(trimmed) || DANGEROUS_CSS_FUNCTIONS_RE.test(trimmed)) {
    return false
  }
  if (HEX_COLOR_RE.test(trimmed) || NAMED_COLOR_RE.test(trimmed) || CSS_VAR_ONLY_RE.test(trimmed)) {
    return true
  }
  const varWithFallback = trimmed.match(CSS_VAR_WITH_FALLBACK_RE)
  if (varWithFallback) {
    return isValidCssColor(varWithFallback[1], depth + 1)
  }
  const normalizedForFn = trimmed.replace(CSS_VAR_TOKEN_RE, "0")
  const fnMatch = normalizedForFn.match(COLOR_FN_RE)
  if (fnMatch) {
    const argsWithoutUnits = fnMatch[1].replace(COLOR_FN_SAFE_UNITS_RE, " ")
    return COLOR_FN_SAFE_ARGS_RE.test(argsWithoutUnits)
  }
  return false
}

function ChartContainer({
  id,
  className,
  children,
  config,
  ...props
}: ComponentProps<"div"> & {
  config: ChartConfig
  children: ComponentProps<
    typeof RechartsPrimitive.ResponsiveContainer
  >["children"]
}) {
  const uniqueId = useId()
  const chartId = `chart-${sanitizeChartId(id || uniqueId)}`

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={cn(
          "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border [&_.recharts-radial-bar-background-sector]:fill-muted [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-reference-line_[stroke='#ccc']]:stroke-border flex aspect-video justify-center text-xs [&_.recharts-dot[stroke='#fff']]:stroke-transparent [&_.recharts-layer]:outline-hidden [&_.recharts-sector]:outline-hidden [&_.recharts-sector[stroke='#fff']]:stroke-transparent [&_.recharts-surface]:outline-hidden",
          className
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

const ChartStyle = ({ id, config }: { id: string; config: ChartConfig }) => {
  if (!isValidChartId(id)) {
    return null
  }

  const colorConfig = Object.entries(config).filter(
    ([, itemConfig]) => itemConfig.theme || itemConfig.color
  )

  if (!colorConfig.length) {
    return null
  }

  const themeBlocks = Object.entries(THEMES)
    .map(([theme, prefix]) => {
      const declarations = colorConfig
        .map(([key, itemConfig]) => {
          const safeKey = sanitizeChartKey(key)
          if (!safeKey) {
            return null
          }
          const color =
            itemConfig.theme?.[theme as keyof typeof itemConfig.theme] ||
            itemConfig.color
          if (!color || !isValidCssColor(color)) {
            return null
          }
          return `  --color-${safeKey}: ${color.trim()};`
        })
        .filter((line): line is string => line !== null)

      if (declarations.length === 0) {
        return null
      }

      return `${prefix} [data-chart=${id}] {\n${declarations.join("\n")}\n}`
    })
    .filter((block): block is string => block !== null)

  if (themeBlocks.length === 0) {
    return null
  }

  return (
    <style
      dangerouslySetInnerHTML={{
        __html: themeBlocks.join("\n"),
      }}
    />
  )
}

const ChartTooltip = RechartsPrimitive.Tooltip

function ChartTooltipContent({
  active,
  payload,
  className,
  indicator = "dot",
  hideLabel = false,
  hideIndicator = false,
  label,
  labelFormatter,
  labelClassName,
  formatter,
  color,
  nameKey,
  labelKey,
}: ComponentProps<typeof RechartsPrimitive.Tooltip> &
  ComponentProps<"div"> & {
    payload?: any[]
    label?: any
    hideLabel?: boolean
    hideIndicator?: boolean
    indicator?: "line" | "dot" | "dashed"
    nameKey?: string
    labelKey?: string
  }) {
  const { config } = useChart()

  const tooltipLabel = useMemo(() => {
    if (hideLabel || !payload?.length) {
      return null
    }

    const [item] = payload
    const key = `${labelKey || item?.dataKey || item?.name || "value"}`
    const itemConfig = getPayloadConfigFromPayload(config, item, key)
    const value =
      !labelKey && typeof label === "string"
        ? config[label as keyof typeof config]?.label || label
        : itemConfig?.label

    if (labelFormatter) {
      return (
        <div className={cn("font-medium", labelClassName)}>
          {labelFormatter(value, payload)}
        </div>
      )
    }

    if (!value) {
      return null
    }

    return <div className={cn("font-medium", labelClassName)}>{value}</div>
  }, [
    label,
    labelFormatter,
    payload,
    hideLabel,
    labelClassName,
    config,
    labelKey,
  ])

  if (!active || !payload?.length) {
    return null
  }

  const nestLabel = payload.length === 1 && indicator !== "dot"

  return (
    <div
      className={cn(
        "border-border/50 bg-background grid min-w-[8rem] items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs shadow-xl",
        className
      )}
    >
      {!nestLabel ? tooltipLabel : null}
      <div className="grid gap-1.5">
        {payload.map((item, index) => {
          const key = `${nameKey || item.name || item.dataKey || "value"}`
          const itemConfig = getPayloadConfigFromPayload(config, item, key)
          const indicatorColor = color || item.payload.fill || item.color

          return (
            <div
              key={item.dataKey}
              className={cn(
                "[&>svg]:text-muted-foreground flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5",
                indicator === "dot" && "items-center"
              )}
            >
              {formatter && item?.value !== undefined && item.name ? (
                formatter(item.value, item.name, item, index, item.payload)
              ) : (
                <>
                  {itemConfig?.icon ? (
                    <itemConfig.icon />
                  ) : (
                    !hideIndicator && (
                      <div
                        className={cn(
                          "shrink-0 rounded-[2px] border-(--color-border) bg-(--color-bg)",
                          {
                            "h-2.5 w-2.5": indicator === "dot",
                            "w-1": indicator === "line",
                            "w-0 border-[1.5px] border-dashed bg-transparent":
                              indicator === "dashed",
                            "my-0.5": nestLabel && indicator === "dashed",
                          }
                        )}
                        style={
                          {
                            "--color-bg": indicatorColor,
                            "--color-border": indicatorColor,
                          } as CSSProperties
                        }
                      />
                    )
                  )}
                  <div
                    className={cn(
                      "flex flex-1 justify-between leading-none",
                      nestLabel ? "items-end" : "items-center"
                    )}
                  >
                    <div className="grid gap-1.5">
                      {nestLabel ? tooltipLabel : null}
                      <span className="text-muted-foreground">
                        {itemConfig?.label || item.name}
                      </span>
                    </div>
                    {item.value && (
                      <span className="text-foreground font-mono font-medium tabular-nums">
                        {item.value.toLocaleString()}
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const ChartLegend = RechartsPrimitive.Legend

function ChartLegendContent({
  className,
  hideIcon = false,
  payload,
  verticalAlign = "bottom",
  nameKey,
}: ComponentProps<"div"> & {
    payload?: any[]
    verticalAlign?: "bottom" | "top" | string
  } & {
    hideIcon?: boolean
    nameKey?: string
  }) {
  const { config } = useChart()

  if (!payload?.length) {
    return null
  }

  return (
    <div
      className={cn(
        "flex items-center justify-center gap-4",
        verticalAlign === "top" ? "pb-3" : "pt-3",
        className
      )}
    >
      {payload.map((item) => {
        const key = `${nameKey || item.dataKey || "value"}`
        const itemConfig = getPayloadConfigFromPayload(config, item, key)

        return (
          <div
            key={item.value}
            className={cn(
              "[&>svg]:text-muted-foreground flex items-center gap-1.5 [&>svg]:h-3 [&>svg]:w-3"
            )}
          >
            {itemConfig?.icon && !hideIcon ? (
              <itemConfig.icon />
            ) : (
              <div
                className="h-2 w-2 shrink-0 rounded-[2px]"
                style={{
                  backgroundColor: item.color,
                }}
              />
            )}
            {itemConfig?.label}
          </div>
        )
      })}
    </div>
  )
}

// Helper to extract item config from a payload.
function getPayloadConfigFromPayload(
  config: ChartConfig,
  payload: unknown,
  key: string
) {
  if (typeof payload !== "object" || payload === null) {
    return undefined
  }

  const payloadPayload =
    "payload" in payload &&
    typeof payload.payload === "object" &&
    payload.payload !== null
      ? payload.payload
      : undefined

  let configLabelKey: string = key

  if (
    key in payload &&
    typeof payload[key as keyof typeof payload] === "string"
  ) {
    configLabelKey = payload[key as keyof typeof payload] as string
  } else if (
    payloadPayload &&
    key in payloadPayload &&
    typeof payloadPayload[key as keyof typeof payloadPayload] === "string"
  ) {
    configLabelKey = payloadPayload[
      key as keyof typeof payloadPayload
    ] as string
  }

  return configLabelKey in config
    ? config[configLabelKey]
    : config[key as keyof typeof config]
}

export {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
  ChartStyle,
  isValidChartId,
  sanitizeChartId,
  sanitizeChartKey,
  isValidCssColor,
}
