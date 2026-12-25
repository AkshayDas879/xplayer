import { Routes } from '@angular/router';
import { Home } from './components/home/home';
import { Player } from './components/player/player';

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'player', component: Player },
  { path: '**', redirectTo: '' },
];
