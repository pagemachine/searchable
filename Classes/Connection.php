<?php

namespace PAGEmachine\Searchable;

use Elasticsearch\Client;
use Elasticsearch\ClientBuilder;
use PAGEmachine\Searchable\Service\ExtconfService;

/*
 * This file is part of the Pagemachine Searchable project.
 */

/**
 * Manages the ES connection with settings
 */
class Connection
{
    /**
     * The cached ES client
     *
     * @var Client|null
     */
    protected static $client;

    /**
     * Returns the (configured) ES Client
     *
     * @return Client
     */
    public static function getClient()
    {
        if (self::$client == null) {
            self::$client = ClientBuilder::create()
                ->setHosts(ExtconfService::getInstance()->getHostsSettings())
                ->setRetries(5)
                ->build();
        }
        return self::$client;
    }

    /**
     * Tries to (re-)build the client to check if nodes are available
     *
     * @return bool
     */
    public static function isHealthy()
    {
        $ping = self::getClient()->ping();

        return $ping;
    }
}
