/** Proposition du plan du 13 févr. (décision du 27/12) : Aujourd'hui et Plan. L'appli propose, l'utilisateur valide. */
export function F13Offer({ onAccept }: { onAccept: () => void | Promise<void> }) {
  return (
    <section class="card resume" data-testid="f13-offer">
      <h2>Nouveau plan : test le 13 févr.</h2>
      <p class="small">
        Le calendrier repart d’aujourd’hui, sans les questions déjà faites, avec une semaine de rattrapage et 30 questions Data Insights générées par
        semaine. L’ancien plan reste consultable dans l’onglet Plan.
      </p>
      <div class="actions">
        <button class="btn primary" onClick={() => void onAccept()}>
          Passer au plan du 13 févr.
        </button>
      </div>
    </section>
  );
}
