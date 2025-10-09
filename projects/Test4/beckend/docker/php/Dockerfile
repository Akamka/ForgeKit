FROM php:8.3-fpm-alpine
RUN apk add --no-cache bash icu-dev libxml2-dev oniguruma-dev $PHPIZE_DEPS
RUN docker-php-ext-install pdo pdo_mysql mbstring xml bcmath
WORKDIR /var/www/html
