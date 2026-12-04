package com.mythseal.game;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MythsealSessionPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
