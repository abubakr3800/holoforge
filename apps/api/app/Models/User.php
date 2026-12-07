<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

final class User extends Authenticatable
{
    use HasApiTokens, Notifiable;

    protected $table = 'users';
    protected $fillable = ['name', 'email', 'password', 'locale', 'digits'];
    protected $hidden = ['password', 'remember_token'];
    protected $casts = ['password' => 'hashed', 'email_verified_at' => 'datetime'];
}
