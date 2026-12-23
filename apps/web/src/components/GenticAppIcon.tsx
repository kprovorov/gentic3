// The production icon, as GitHub shows the Gentic app, whatever this build's channel.
import appIconUrl from "../../../../assets/prod/gentic-black-web-apple-touch-180.png";

export function GenticAppIcon(props: { readonly className?: string }) {
  return <img src={appIconUrl} alt="" className={props.className} />;
}
