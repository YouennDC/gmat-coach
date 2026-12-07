import type { ComponentChildren } from 'preact';
import { useErrorBoundary } from 'preact/hooks';

/**
 * Barrière d'erreur d'un bloc : si l'affichage de ses enfants échoue, le bloc est remplacé par un
 * message avec « Réessayer », et les autres blocs de la page restent affichés.
 * (Sans barrière, Preact laisse l'écran précédent en place, par exemple « Chargement… ».)
 */
export function Guard(props: { name: string; onRetry?: () => void | Promise<void>; children: ComponentChildren }) {
  const [error, reset] = useErrorBoundary((e) => console.error(`Bloc « ${props.name} » :`, e));
  if (error) return <BlockError name={props.name} error={error} onRetry={async () => {
    await props.onRetry?.();
    reset();
  }} />;
  return <>{props.children}</>;
}

export function BlockError(props: { name: string; error: unknown; onRetry: () => void | Promise<void> }) {
  const msg = props.error instanceof Error ? props.error.message : String(props.error);
  return (
    <section class="card report ko" role="alert" data-testid="block-error">
      <p class="small">
        <strong>{props.name}</strong> : affichage impossible ({msg}). Le reste de la page reste utilisable.
      </p>
      <div class="actions">
        <button class="btn" onClick={() => void props.onRetry()}>
          Réessayer
        </button>
      </div>
    </section>
  );
}
