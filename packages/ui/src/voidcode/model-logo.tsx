import { createContext, createMemo, Show, useContext, type Component, type ParentProps } from "solid-js"
import { modelIconVariant, modelMonogram, resolveModelIcon, type ModelIconStyle } from "./model-icon"

const defaultStyle: ModelIconStyle = "brand"
const ModelIconStyleContext = createContext<{ mode: () => ModelIconStyle }>({ mode: () => defaultStyle })

export const ModelIconStyleProvider: Component<ParentProps<{ mode: ModelIconStyle }>> = (props) => (
  <ModelIconStyleContext.Provider value={{ mode: () => props.mode }}>{props.children}</ModelIconStyleContext.Provider>
)

export const ModelLogo: Component<{
  providerID: string
  modelID: string
  size?: number
  class?: string
}> = (props) => {
  const style = useContext(ModelIconStyleContext)
  const icon = createMemo(() => resolveModelIcon(props.providerID, props.modelID))
  const variant = createMemo(() => {
    const name = icon()
    return name ? modelIconVariant(name, style.mode()) : undefined
  })
  const dimension = () => props.size ?? 16

  return (
    <Show
      when={variant()}
      fallback={
        <span
          class={props.class ? `voidcode-model-logo voidcode-model-logo--fallback ${props.class}` : "voidcode-model-logo voidcode-model-logo--fallback"}
          style={{ width: `${dimension()}px`, height: `${dimension()}px` }}
          aria-hidden="true"
        >
          {modelMonogram(props.providerID, props.modelID)}
        </span>
      }
    >
      {(value) => (
        <img
          class={props.class ? `voidcode-model-logo ${props.class}` : "voidcode-model-logo"}
          data-tone={value().tone}
          src={value().src}
          width={dimension()}
          height={dimension()}
          alt=""
          aria-hidden="true"
          loading="lazy"
        />
      )}
    </Show>
  )
}
