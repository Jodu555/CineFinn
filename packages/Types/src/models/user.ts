export enum Role {
    Admin = 3,
    Mod = 2,
    User = 1,
}

export interface Account {
    UUID: string;
    username: string;
    password?: string;
    email: string;
    role: Role;
    settings: SettingsObject;
    emailVerifyCode: string;
    activityDetails: {
        lastHandshake: string;
        lastLogin: string;
    };
    status: 'active' | 'suspended' | 'deleted' | 'trial';
}

export type SettingsObject = {
    preferredLanguage: {
        title: string;
        value: string;
        type: 'select';
        options: string[];
    };
    showVideoTitleContainer: {
        title: string;
        type: 'checkbox';
        value: boolean;
    };
    showLatestWatchButton: {
        title: string;
        type: 'checkbox';
        value: boolean;
    };
    developerMode: {
        title: string;
        type: 'checkbox';
        value: boolean;
    };
    autoSkip: {
        title: string;
        type: 'checkbox';
        value: boolean;
    };
    skipSegments: {
        title: string;
        type: 'checkbox';
        value: boolean;
    };
    enableBetaFeatures: {
        title: string;
        type: 'checkbox';
        value: boolean;
    };
    volume: {
        type: 'hide';
        value: number;
    };
    seasonPicker: {
        type: 'hide';
        value: SeasonPickerLayout;
        options: typeof seasonLayouts;
    }
};

export const seasonLayouts = ['dropdown', 'pills', 'timeline'] as const;
export type SeasonPickerLayout = (typeof seasonLayouts)[number];

export interface AuthToken {
    TOKEN: string;
    account_UUID: string;
}

export interface Email<T extends EmailTypes = EmailTypes> {
    UUID: string;
    account_UUID: string;
    email_type: T;
    status: EmailStatus;
    subject: string;
    html: string;
    text: string;
    data: EmailDataType<T>;
    sent_at: number;
    created_at: number;
}

export type EmailTypes = 'VERIFICATION' | 'PASSWORD_RESET';
export type EmailStatus = 'PENDING' | 'SENT';

export type EmailDataType<T extends EmailTypes> =
    T extends 'VERIFICATION' ? { verificationToken: string; } :
    T extends 'PASSWORD_RESET' ? { forgotPasswordToken: string; } :
    undefined;
