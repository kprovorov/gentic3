import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function GenticWordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg accessibilityLabel="Gentic" height={props.height} width={props.height} viewBox="0 0 56 56">
      <ThemedPath
        d="M48.808 9.264A28 28 0 0 0 0 28V51A5 5 0 0 0 5 56H28A28 28 0 0 0 56 28V23H29V35.5H39.822A14 14 0 1 1 38.404 18.632Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
