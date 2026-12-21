FROM ghcr.io/muchobien/pocketbase:0.40.6

COPY pb_public /pb_public
COPY pb_migrations /pb_migrations

EXPOSE 8090
VOLUME ["/pb_data"]

# The image entrypoint runs `pocketbase serve` with
# `--dir=/pb_data --publicDir=/pb_public` and forwards leading "-" arguments.
CMD ["--migrationsDir=/pb_migrations"]
