FROM php:8.3-fpm-alpine
RUN apk add --no-cache $PHPIZE_DEPS libzip-dev icu-dev zlib-dev file \
 && docker-php-ext-install pdo_mysql zip intl opcache pcntl \
 && pecl install redis && docker-php-ext-enable redis \
 && apk del $PHPIZE_DEPS
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
RUN { echo 'opcache.enable=1'; echo 'opcache.validate_timestamps=0'; echo 'opcache.memory_consumption=256'; echo 'opcache.jit=tracing'; echo 'opcache.jit_buffer_size=64M'; \
      echo 'upload_max_filesize=200M'; echo 'post_max_size=210M'; echo 'memory_limit=512M'; } > /usr/local/etc/php/conf.d/hf.ini
WORKDIR /var/www/html
