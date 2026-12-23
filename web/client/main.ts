import { setUpDateRange } from './dateRange';
import { setUpGraph } from './graph';
import { setUpInsights } from './insights';
import { setUpPrograms, setUpSessions } from './programs';
import { setUpStruggle } from './struggle';
import { setUpThemePicker } from './theme';
import { saveViewState, setUpViewState } from './viewState';
import { setUpWheel } from './wheel';

setUpThemePicker();
const wheel = setUpWheel(saveViewState);
const insights = setUpInsights();
setUpStruggle();
setUpPrograms();
setUpSessions();
setUpGraph();
setUpViewState(wheel);
setUpDateRange(insights);
