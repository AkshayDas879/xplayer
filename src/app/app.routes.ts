import { Routes } from '@angular/router';
import { Player } from './components/player/player';

export const routes: Routes = [
  { path: '', component: Player },
  { path: '**', redirectTo: '' },
];
