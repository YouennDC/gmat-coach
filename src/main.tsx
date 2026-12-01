import { render } from 'preact';
import { App } from './ui/App';
import { captureInstallPrompt, requestPersist } from './ui/platform';
import './ui/styles.css';

// Installation (Chrome Android) et conservation des données : au démarrage, sans bloquer l'affichage.
captureInstallPrompt();
void requestPersist();

const root = document.getElementById('app');
if (root) render(<App />, root);
