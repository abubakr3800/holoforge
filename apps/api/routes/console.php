<?php

use Illuminate\Support\Facades\Schedule;

// Needs one cron line on the server:  * * * * * cd /var/www/html && php artisan schedule:run >> /dev/null 2>&1
Schedule::command('hf:db:partitions --ahead=6 --keep=18')->monthlyOn(1, '03:00')->onOneServer();
Schedule::command('horizon:snapshot')->everyFiveMinutes();
